<?php

namespace App\Services;

use App\Enums\Account;
use App\Enums\PaymentMethod;
use App\Exceptions\DomainRuleException;
use App\Models\Customer;
use App\Models\Payment;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\SaleReturn;
use App\Models\SaleReturnItem;
use App\Support\Decimal;
use App\Support\TenantContext;
use Brick\Math\BigDecimal;
use Brick\Math\RoundingMode;

/** Returns of some or all goods of a sale. The sale itself never changes. */
final class SaleReturnService
{
    public function __construct(
        private TenantContext $context,
        private Documents $documents,
        private Stock $stock,
        private Ledger $ledger,
        private Audit $audit,
        private Lots $lots,
        private Serials $serials,
        private VatForms $forms,
    ) {}

    /**
     * What a return would be worth, without recording anything.
     *
     * @param  array{items: list<array{sale_item_id: string, quantity: string}>, settle: string}  $data
     * @return array{total: BigDecimal, credited: BigDecimal, refunded: BigDecimal, cost: BigDecimal, vat: BigDecimal, lines: list<array>}
     */
    public function plan(Sale $sale, array $data): array
    {
        if ($sale->status !== 'posted') {
            throw new DomainRuleException('already_reversed', 'This sale is already cancelled.', 409);
        }
        $items = $sale->items()->orderBy('id')->get();
        // Each line carries its share of the invoice discount, so the customer gets back what was really paid.
        $net = array_combine($items->pluck('id')->all(), Decimal::allocate(Decimal::of($sale->total), $items->map(fn (SaleItem $i) => Decimal::of($i->line_total))->all()));
        $before = $this->returned($items->pluck('id')->all());

        $lines = [];
        foreach ($data['items'] as $wanted) {
            $item = $items->firstWhere('id', $wanted['sale_item_id'])
                ?? throw new DomainRuleException('return_item_unknown', 'This product is not on the receipt.', 404);
            $quantity = Decimal::of($wanted['quantity']);
            $sold = Decimal::of($item->quantity);
            $past = $before[$item->id] ?? null;
            $after = Decimal::of($past?->quantity)->plus($quantity);
            if ($after->isGreaterThan($sold)) {
                throw new DomainRuleException('return_too_many', "Too many of {$item->name}.", 409, [
                    'name' => $item->name, 'available' => (string) $sold->minus(Decimal::of($past?->quantity)),
                ]);
            }
            // Shares are taken from the running total, so several small returns add up to the line exactly.
            $share = fn (BigDecimal|string $whole, $taken) => Decimal::of($whole)->multipliedBy($after)->dividedBy($sold, 2, RoundingMode::HalfUp)->minus(Decimal::of($taken));
            $lines[] = compact('item', 'quantity') + ['serials' => Serials::clean($wanted['serials'] ?? null)] + ['amount' => $share($net[$item->id], $past?->amount), 'cost' => $share($item->cost, $past?->cost), 'vat' => $share($item->vat, $past?->vat)];
        }

        $total = Decimal::sum(array_column($lines, 'amount'));
        $credited = Decimal::money(0);
        if ($sale->customer_id && $data['settle'] === 'due_first') {
            $balance = $this->ledger->customerBalance($sale->customer_id);
            $credited = $balance->isNegative() ? $credited : BigDecimal::min($balance, $total);
        }

        return ['total' => $total, 'credited' => $credited, 'refunded' => $total->minus($credited), 'cost' => Decimal::sum(array_column($lines, 'cost')), 'vat' => Decimal::sum(array_column($lines, 'vat')), 'lines' => $lines];
    }

    public function create(Sale $sale, array $data): SaleReturn
    {
        return $this->documents->once(SaleReturn::class, $data['client_id'], $data + ['sale' => $sale->id], function (string $hash) use ($sale, $data) {
            // Locked so two returns at once cannot take back more than was sold.
            $sale = Sale::whereKey($sale->id)->lockForUpdate()->firstOrFail();
            $this->context->assertHere($sale->branch_id);
            if ($sale->customer_id) {
                Customer::withTrashed()->whereKey($sale->customer_id)->lockForUpdate()->first();
            }
            $plan = $this->plan($sale, $data);
            $method = PaymentMethod::from($data['method'] ?? 'cash');
            $restock = (bool) $data['restock'];
            $now = now();

            $return = SaleReturn::create([
                'branch_id' => $sale->branch_id,
                'user_id' => auth()->id(),
                'client_id' => $data['client_id'],
                'client_hash' => $hash,
                'number' => $this->documents->nextNumber('sale_return', 'R'),
                'sale_id' => $sale->id,
                'customer_id' => $sale->customer_id,
                'total' => (string) $plan['total'],
                'credited' => (string) $plan['credited'],
                'refunded' => (string) $plan['refunded'],
                'cost' => (string) $plan['cost'],
                'vat' => (string) $plan['vat'],
                'credit_note_number' => $sale->vat_invoice_number ? $this->forms->nextCreditNote($now) : null,
                'method' => $method,
                'restocked' => $restock,
                'reason' => $data['reason'],
                'occurred_at' => $now,
            ]);

            $goods = [];
            foreach ($plan['lines'] as $line) {
                if ($line['item']->serials) {
                    // An offline sale may lack some numbers. Then the pieces cannot all be told apart.
                    if (Decimal::of($line['item']->quantity)->isEqualTo(count($line['item']->serials))) {
                        Serials::assertCount($line['serials'], $line['quantity'], $line['item']->name);
                    }
                    $this->serials->takeBack($line['item'], $line['serials'], $restock ? Serials::IN_STOCK : Serials::DAMAGED);
                }
                SaleReturnItem::create([
                    'sale_return_id' => $return->id, 'sale_item_id' => $line['item']->id,
                    'quantity' => (string) $line['quantity'], 'amount' => (string) $line['amount'], 'cost' => (string) $line['cost'], 'vat' => (string) $line['vat'],
                    'serials' => $line['serials'] ?: null,
                ]);
                if ($id = $line['item']->variant_id) {
                    $goods[$id]['quantity'] = Decimal::of($goods[$id]['quantity'] ?? 0)->plus($line['quantity']);
                    $goods[$id]['cost'] = Decimal::of($goods[$id]['cost'] ?? 0)->plus($line['cost']);
                }
            }

            $rows = $restock && $goods ? $this->stock->lock(array_keys($goods)) : [];
            $lines = [
                Ledger::debit(Account::SalesReturn, $plan['total']->minus($plan['vat'])),
                Ledger::debit(Account::Vat, $plan['vat']),
                Ledger::credit($method->account(), $plan['refunded']),
                // Goods that cannot be sold again are a loss, not stock.
                Ledger::debit($restock ? Account::Inventory : Account::StockLoss, $plan['cost']),
                Ledger::credit(Account::CostOfGoods, $plan['cost']),
            ];
            if ($sale->customer_id) {
                // The customer's khata shows the goods coming back, and then any money handed over.
                $lines[] = Ledger::credit(Account::Receivable, $plan['total'], $sale->customer_id);
                $lines[] = Ledger::debit(Account::Receivable, $plan['refunded'], $sale->customer_id);
            }
            $journal = $this->ledger->post('sale_return', $lines, $now, $return, $data['reason']);

            foreach ($rows as $id => $row) {
                $this->stock->move($row, 'sale_return', $goods[$id]['quantity'], $goods[$id]['cost'], $journal, $data['reason']);
                // Goods sold below zero come back at another cost. An empty shelf must be worth nothing.
                $left = Decimal::of($row->value);
                if (Decimal::of($row->quantity)->isZero() && ! $left->isZero()) {
                    $fix = $this->ledger->post('cost_correction', [
                        Ledger::debit(Account::CostOfGoods, $left),
                        Ledger::credit(Account::Inventory, $left),
                    ], $now, $return);
                    $this->stock->move($row, 'cost_correction', Decimal::of(0), $left->negated(), $fix);
                }
            }
            if ($restock) {
                foreach ($plan['lines'] as $line) {
                    $this->lots->putBack($line['item']->id, $line['quantity'], 'sale_return');
                }
                foreach ($rows as $row) {
                    $this->lots->fit($row);
                }
            }
            if ($plan['refunded']->isPositive()) {
                Payment::create([
                    'journal_entry_id' => $journal->id, 'user_id' => auth()->id(), 'direction' => 'out', 'method' => $method,
                    'amount' => (string) $plan['refunded'], 'customer_id' => $sale->customer_id, 'sale_id' => $sale->id, 'occurred_at' => $now,
                ]);
            }
            $this->audit->record('sale.returned', $sale, ['number' => $sale->number, 'return' => $return->number, 'total' => $return->total, 'reason' => $data['reason']]);

            return $return;
        });
    }

    /** @return array<string, object> quantity, amount and cost already returned, by sale item */
    public function returned(array $saleItemIds): array
    {
        return SaleReturnItem::whereIn('sale_item_id', $saleItemIds)->groupBy('sale_item_id')
            ->selectRaw('sale_item_id, sum(quantity)::text AS quantity, sum(amount)::text AS amount, sum(cost)::text AS cost, sum(vat)::text AS vat')
            ->toBase()->get()->keyBy('sale_item_id')->all();
    }
}
