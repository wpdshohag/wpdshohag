<?php

namespace App\Services;

use App\Enums\Account;
use App\Enums\PaymentMethod;
use App\Exceptions\DomainRuleException;
use App\Models\Payment;
use App\Models\Purchase;
use App\Models\PurchaseItem;
use App\Models\PurchaseReturn;
use App\Models\PurchaseReturnItem;
use App\Models\Supplier;
use App\Support\Decimal;
use App\Support\TenantContext;
use Brick\Math\BigDecimal;
use Brick\Math\RoundingMode;

/** Goods sent back to a supplier. The bill itself never changes. */
final class PurchaseReturnService
{
    public function __construct(
        private TenantContext $context,
        private Documents $documents,
        private Stock $stock,
        private Ledger $ledger,
        private Audit $audit,
        private Lots $lots,
        private Serials $serials,
    ) {}

    /**
     * @param  array{client_id: string, items: list<array{purchase_item_id: string, quantity: string, serials?: ?list<string>}>,
     *     settle: string, method: string, reason: string}  $data
     */
    public function create(Purchase $purchase, array $data): PurchaseReturn
    {
        return $this->documents->once(PurchaseReturn::class, $data['client_id'], $data + ['purchase' => $purchase->id], function (string $hash) use ($purchase, $data) {
            // Locked so two returns at once cannot send back more than was bought.
            $purchase = Purchase::whereKey($purchase->id)->lockForUpdate()->firstOrFail();
            $this->context->assertHere($purchase->branch_id);
            $supplier = $purchase->supplier_id ? Supplier::withTrashed()->whereKey($purchase->supplier_id)->lockForUpdate()->first() : null;
            $lines = $this->lines($purchase, $data['items']);
            $rows = $this->stock->lock(array_map(fn ($line) => $line['item']->variant_id, $lines));

            $wanted = [];
            foreach ($lines as $line) {
                $id = $line['item']->variant_id;
                $wanted[$id] = ($wanted[$id] ?? Decimal::of(0))->plus($line['quantity']);
                if ($problem = $this->stock->shortage($rows[$id], $wanted[$id], $line['item']->name)) {
                    throw $problem;
                }
            }
            $costs = [];
            foreach ($wanted as $id => $quantity) {
                $costs[$id] = $this->stock->costOf($rows[$id], $quantity);
            }

            $total = Decimal::sum(array_column($lines, 'amount'));
            $credited = Decimal::money(0);
            if ($supplier && $data['settle'] === 'due_first') {
                $credited = BigDecimal::min(BigDecimal::max($this->ledger->supplierBalance($supplier->id), $credited), $total);
            }
            $refunded = $total->minus($credited);
            $vat = Decimal::sum(array_column($lines, 'vat'));
            $cost = Decimal::sum($costs);
            $method = PaymentMethod::from($data['method']);
            $now = now();
            $return = PurchaseReturn::create([
                'branch_id' => $purchase->branch_id,
                'user_id' => auth()->id(),
                'client_id' => $data['client_id'],
                'client_hash' => $hash,
                'number' => $this->documents->nextNumber('purchase_return', 'PR'),
                'purchase_id' => $purchase->id,
                'supplier_id' => $purchase->supplier_id,
                'total' => (string) $total,
                'credited' => (string) $credited,
                'refunded' => (string) $refunded,
                'cost' => (string) $cost,
                'vat_credit' => (string) $vat,
                'method' => $method,
                'reason' => $data['reason'],
                'occurred_at' => $now,
            ]);

            foreach ($lines as $line) {
                PurchaseReturnItem::create([
                    'purchase_return_id' => $return->id, 'purchase_item_id' => $line['item']->id,
                    'quantity' => (string) $line['quantity'], 'amount' => (string) $line['amount'], 'vat_credit' => (string) $line['vat'], 'serials' => $line['serials'] ?: null,
                ]);
                $this->serials->sendBack($line['item'], $line['serials']);
                if ($line['item']->expires_on) {
                    $this->lots->sendBack($rows[$line['item']->variant_id], $line['quantity'], $line['item']->expires_on->toDateString(), $line['item']->batch_no);
                }
            }

            $entries = [
                Ledger::debit($method->account(), $refunded),
                // Goods leave at their average cost. What the supplier gives above or below that is part of the cost of goods.
                Ledger::credit(Account::Inventory, $cost),
                Ledger::credit(Account::CostOfGoods, $total->minus($vat)->minus($cost)),
                // The credit taken with the bill goes back with the goods.
                Ledger::credit(Account::Vat, $vat),
            ];
            if ($supplier) {
                $entries[] = Ledger::debit(Account::Payable, $total, supplierId: $supplier->id);
                $entries[] = Ledger::credit(Account::Payable, $refunded, supplierId: $supplier->id);
            }
            $journal = $this->ledger->post('purchase_return', $entries, $now, $return, $data['reason']);
            foreach ($costs as $id => $value) {
                $this->stock->move($rows[$id], 'purchase_return', $wanted[$id]->negated(), $value->negated(), $journal, $data['reason']);
            }
            if ($refunded->isPositive()) {
                Payment::create([
                    'journal_entry_id' => $journal->id, 'user_id' => auth()->id(), 'direction' => 'in', 'method' => $method,
                    'amount' => (string) $refunded, 'supplier_id' => $purchase->supplier_id, 'purchase_id' => $purchase->id, 'occurred_at' => $now,
                ]);
            }
            $this->audit->record('purchase.returned', $purchase, ['number' => $purchase->number, 'return' => $return->number, 'total' => $return->total, 'reason' => $data['reason']]);

            return $return;
        });
    }

    /** @return array<string, object> quantity, amount and VAT credit already sent back, by purchase item */
    public function returned(array $itemIds): array
    {
        return PurchaseReturnItem::whereIn('purchase_item_id', $itemIds)->groupBy('purchase_item_id')
            ->selectRaw('purchase_item_id, sum(quantity)::text AS quantity, sum(amount)::text AS amount, sum(vat_credit)::text AS vat')->toBase()->get()->keyBy('purchase_item_id')->all();
    }

    /** @return list<array{item: PurchaseItem, quantity: BigDecimal, amount: BigDecimal, vat: BigDecimal, serials: list<string>}> */
    private function lines(Purchase $purchase, array $wanted): array
    {
        $items = $purchase->items()->get()->keyBy('id');
        $before = $this->returned($items->keys()->all());

        return array_map(function (array $want) use ($items, $before) {
            $item = $items[$want['purchase_item_id']] ?? throw new DomainRuleException('return_item_unknown', 'This product is not on the bill.', 404);
            $quantity = Decimal::of($want['quantity']);
            $past = $before[$item->id] ?? null;
            $after = Decimal::of($past?->quantity)->plus($quantity);
            if ($after->isGreaterThan($item->quantity)) {
                throw new DomainRuleException('return_too_many', "Too many of {$item->name}.", 409, [
                    'name' => $item->name, 'available' => (string) Decimal::of($item->quantity)->minus(Decimal::of($past?->quantity)),
                ]);
            }
            $serials = Serials::clean($want['serials'] ?? null);
            if ($item->serials) {
                Serials::assertCount($serials, $quantity, $item->name);
            }
            // The share of what was really paid, taken from the running total so that small returns add up exactly.
            $share = fn (string $whole, ?string $taken) => Decimal::of($whole)->multipliedBy($after)->dividedBy($item->quantity, 2, RoundingMode::HalfUp)->minus(Decimal::of($taken));
            $amount = $share($item->landed_value, $past?->amount);
            $vat = $share($item->vat_credit, $past?->vat);

            return compact('item', 'quantity', 'amount', 'vat', 'serials');
        }, $wanted);
    }
}
