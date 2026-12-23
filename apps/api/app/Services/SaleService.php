<?php

namespace App\Services;

use App\Enums\Account;
use App\Enums\PaymentMethod;
use App\Enums\Permission;
use App\Exceptions\DomainRuleException;
use App\Models\CashCount;
use App\Models\Customer;
use App\Models\Delivery;
use App\Models\Instalment;
use App\Models\JournalEntry;
use App\Models\Payment;
use App\Models\ProductVariant;
use App\Models\Quote;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Support\Decimal;
use App\Support\TenantContext;
use Brick\Math\BigDecimal;
use Brick\Math\RoundingMode;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\DB;

final class SaleService
{
    private const OFFLINE_DAYS = 30;

    public function __construct(
        private TenantContext $context,
        private Documents $documents,
        private Stock $stock,
        private Ledger $ledger,
        private Audit $audit,
        private Lots $lots,
        private Serials $serials,
        private QuoteService $quotes,
        private CommissionService $commission,
        private VatForms $forms,
    ) {}

    /**
     * Records a sale with its payments, Baki, stock and ledger lines, or nothing at all.
     *
     * @param  array{client_id: string, seller_id?: ?string, quote_id?: ?string, customer_id?: ?string, new_customer?: ?array{name: string, phone: string}, invoice_discount?: string,
     *     offline?: bool, sold_at?: string, due_date?: ?string,
     *     items: list<array{variant_id?: ?string, name?: ?string, quantity: string, unit_price: string, discount?: string, serials?: list<string>}>,
     *     instalments?: list<array{due_on: string, amount: string}>,
     *     payments?: list<array{method: string, amount: string, reference?: ?string}>}  $data
     */
    public function create(array $data): Sale
    {
        // A till that lost its connection sends the same sale again with these two added.
        // They are left out of the comparison, so the server recognises it and records it once.
        $content = array_diff_key($data, ['offline' => 0, 'sold_at' => 0]);

        return $this->documents->once(Sale::class, $data['client_id'], $content, fn (string $hash) => $this->post($data, $hash));
    }

    /**
     * An online sale that breaks a rule is refused. An offline one has already happened: the goods and the money
     * changed hands. It is recorded as it was, and what it broke is kept as flags for the owner to review.
     */
    private function post(array $data, string $hash): Sale
    {
        $offline = (bool) ($data['offline'] ?? false);
        $flags = [];
        $refuse = function (DomainRuleException $problem, array $extra = []) use ($offline, &$flags) {
            if (! $offline) {
                throw $problem;
            }
            $flags[] = ['code' => $problem->errorCode] + $extra + $problem->details;
        };
        $now = now();
        $soldAt = $offline ? $this->soldAt($data['sold_at'], $now, $flags) : $now;

        $variants = ProductVariant::with(['product' => fn ($q) => $q->withTrashed()])->when($offline, fn ($q) => $q->withTrashed())
            ->whereIn('id', array_filter(array_column($data['items'], 'variant_id')))->get()->keyBy('id');

        $quote = $this->quotes->forSale($data['quote_id'] ?? null, $soldAt, $refuse);
        $lines = [];
        foreach ($data['items'] as $item) {
            $price = Decimal::money($item['unit_price']);
            $variant = null;
            if ($id = $item['variant_id'] ?? null) {
                $variant = $variants->get($id);
                $unavailable = new DomainRuleException('product_unavailable', 'A product in this sale is no longer sold.', 409, ['variant_id' => $id]);
                if (! $variant) {
                    throw $unavailable;
                }
                if ($variant->trashed() || $variant->product->trashed() || ! $variant->product->is_active) {
                    $refuse($unavailable, ['name' => $variant->product->name]);
                }
                if (! $price->isEqualTo($variant->sale_price) && ! $quote?->promises($variant->id, $price, Decimal::of($item['quantity']))) {
                    $refuse(new DomainRuleException('price_changed', "The price of {$variant->product->name} has changed.", 409, [
                        'variant_id' => $variant->id, 'name' => $variant->product->name, 'price' => $variant->sale_price,
                    ]), ['sold_price' => (string) $price]);
                }
            }
            $quantity = Decimal::of($item['quantity']);
            $gross = Decimal::money($price->multipliedBy($quantity));
            $discount = Decimal::money($item['discount'] ?? 0);
            if ($discount->isGreaterThan($gross)) {
                throw new DomainRuleException('discount_too_large', 'A discount is larger than the price.');
            }
            $name = $variant ? trim($variant->product->name.' '.$variant->label) : $item['name'];
            $serials = $variant ? Serials::clean($item['serials'] ?? null) : [];
            if ($variant?->product->tracks_serials || $serials) {
                try {
                    Serials::assertCount($serials, $quantity, $name);
                } catch (DomainRuleException $problem) {
                    $refuse($problem);
                }
            }
            $lines[] = compact('variant', 'name', 'price', 'quantity', 'gross', 'discount', 'serials');
        }

        $subtotal = Decimal::sum(array_column($lines, 'gross'));
        $itemDiscount = Decimal::sum(array_column($lines, 'discount'));
        $invoiceDiscount = Decimal::money($data['invoice_discount'] ?? 0);
        $total = $subtotal->minus($itemDiscount)->minus($invoiceDiscount);
        if ($total->isNegative()) {
            throw new DomainRuleException('discount_too_large', 'A discount is larger than the price.');
        }
        $discount = $itemDiscount->plus($invoiceDiscount);
        // Who wrote the quotation had the right to give its discount. It holds while the customer takes at least as much.
        if (! $quote || $discount->isGreaterThan($quote->discount) || $subtotal->isLessThan($quote->subtotal)) {
            $this->checkDiscountLimit($discount, $subtotal, $refuse);
        }

        [$rates, $nets, $vats] = $this->vatOf($lines, $total);
        $vat = Decimal::sum($vats);

        [$payments, $paid, $change] = $this->settle($data['payments'] ?? [], $total);
        $due = $total->minus($paid);
        $customer = $this->customerFor($data, $due, $refuse);
        $this->checkInstalments($data['instalments'] ?? [], $due);

        $rows = $variants->isEmpty() ? [] : $this->stock->lock($variants->keys()->all());
        $wanted = [];
        foreach ($lines as $line) {
            if ($id = $line['variant']?->id) {
                $wanted[$id] = ($wanted[$id] ?? Decimal::of(0))->plus($line['quantity']);
            }
        }
        foreach ($wanted as $id => $quantity) {
            $name = $variants[$id]->product->name;
            if (! $this->context->tenant()->allow_negative_stock && $problem = $this->stock->shortage($rows[$id], $quantity, $name)) {
                $refuse($problem, ['sold' => (string) $quantity]);
            }
        }

        $day = $soldAt->copy()->setTimezone($this->context->tenant()->timezone)->toDateString();
        $lots = array_map(fn ($row) => $this->lots->of($row), $rows);
        $undated = array_map(fn ($row) => $this->lots->undated($row, $lots[$row->variant_id]), $rows);
        $takes = [];
        foreach ($lines as $index => $line) {
            if (! $id = $line['variant']?->id) {
                continue;
            }
            $choice = $this->lots->choose($lots[$id], $undated[$id], $line['quantity'], $day);
            $takes[$index] = $choice['takes'];
            if ($choice['expired']->isPositive()) {
                $refuse(new DomainRuleException('only_expired_left', "The rest of {$line['name']} has expired.", 409, ['name' => $line['name'], 'expired' => (string) $choice['expired']]));
            }
            if ($line['serials'] && $problem = $this->serials->problem($id, $line['name'], $line['serials'])) {
                $refuse($problem);
            }
        }

        // One stock movement per product, with its cost shared across repeated lines.
        $costs = [];
        foreach ($wanted as $id => $quantity) {
            $costs[$id] = $this->stock->costOf($rows[$id], $quantity);
        }
        $lineCosts = [];
        foreach ($costs as $id => $cost) {
            $indexes = array_keys(array_filter($lines, fn ($line) => $line['variant']?->id === $id));
            $shares = Decimal::allocate($cost, array_map(fn ($i) => $lines[$i]['quantity'], $indexes));
            foreach ($indexes as $position => $index) {
                $lineCosts[$index] = $shares[$position];
            }
        }
        $cost = Decimal::sum($costs);
        if ($offline && Decimal::sum(array_column(array_filter($payments, fn ($p) => $p['method'] === PaymentMethod::Cash), 'amount'))->isPositive()
            && CashCount::where('branch_id', $this->context->branch()->id)->where('occurred_at', '>', $soldAt)->exists()) {
            // The box was counted with this money already in it.
            $flags[] = ['code' => 'cash_counted'];
        }

        $seller = $this->commission->seller($data);
        $sale = Sale::create([
            'branch_id' => $this->context->branch()->id,
            'user_id' => auth()->id(),
            'client_id' => $data['client_id'],
            'client_hash' => $hash,
            'number' => $this->documents->nextNumber('sale', 'S'),
            'customer_id' => $customer?->id,
            'worker_id' => $seller?->id,
            'commission_rate' => $seller?->commission_rate,
            'subtotal' => (string) $subtotal,
            'item_discount' => (string) $itemDiscount,
            'invoice_discount' => (string) $invoiceDiscount,
            'total' => (string) $total,
            'paid' => (string) $paid,
            'due' => (string) $due,
            'change' => (string) $change,
            'cost' => (string) $cost,
            'vat' => (string) $vat,
            'vat_invoice_number' => $this->forms->nextInvoice($soldAt),
            'vat_buyer' => $this->forms->buyer($customer),
            'status' => 'posted',
            'occurred_at' => $soldAt,
            'synced_at' => $offline ? $now : null,
            'flags' => $flags ?: null,
        ]);

        foreach ($lines as $index => $line) {
            $variant = $line['variant'];
            $months = $variant?->product->warranty_months;
            $item = SaleItem::create([
                'sale_id' => $sale->id,
                'variant_id' => $variant?->id,
                'name' => $line['name'],
                'unit' => $variant?->product->unit ?? 'pc',
                'quantity' => (string) $line['quantity'],
                'unit_price' => (string) $line['price'],
                'discount' => (string) $line['discount'],
                'line_total' => (string) $line['gross']->minus($line['discount']),
                'cost' => (string) ($lineCosts[$index] ?? Decimal::money(0)),
                'net' => (string) $nets[$index],
                'vat' => (string) $vats[$index],
                'vat_rate' => $rates[$index],
                'serials' => $line['serials'] ?: null,
                'warranty_until' => $months ? CarbonImmutable::parse($day)->addMonthsNoOverflow($months)->toDateString() : null,
            ]);
            if ($variant) {
                $this->lots->sell($takes[$index], $item);
                $this->serials->sell($variant->id, $line['serials'], $item);
            }
        }

        $journalLines = [
            // Prices include VAT. That part belongs to the government and is never the shop's income.
            Ledger::credit(Account::Sales, $subtotal->minus($vat)),
            Ledger::credit(Account::Vat, $vat),
            Ledger::debit(Account::SalesDiscount, $itemDiscount->plus($invoiceDiscount)),
            Ledger::debit(Account::CostOfGoods, $cost),
            Ledger::credit(Account::Inventory, $cost),
        ];
        if ($customer) {
            // The customer's ledger shows the full invoice and then what was paid.
            $journalLines[] = Ledger::debit(Account::Receivable, $total, $customer->id);
            $journalLines[] = Ledger::credit(Account::Receivable, $paid, $customer->id);
        }
        foreach ($payments as $payment) {
            $journalLines[] = Ledger::debit($payment['method']->account(), $payment['amount']);
        }
        $journal = $this->ledger->post('sale', $journalLines, $soldAt, $sale);

        foreach ($costs as $id => $value) {
            $this->stock->move($rows[$id], 'sale', $wanted[$id]->negated(), $value->negated(), $journal);
        }
        foreach ($payments as $payment) {
            Payment::create([
                'journal_entry_id' => $journal->id,
                'user_id' => auth()->id(),
                'direction' => 'in',
                'method' => $payment['method'],
                'amount' => (string) $payment['amount'],
                'reference' => $payment['reference'],
                'customer_id' => $customer?->id,
                'sale_id' => $sale->id,
                'occurred_at' => $soldAt,
            ]);
        }
        foreach ($data['instalments'] ?? [] as $index => $part) {
            Instalment::create(['sale_id' => $sale->id, 'customer_id' => $customer->id, 'position' => $index + 1, 'due_on' => $part['due_on'], 'amount' => $part['amount']]);
        }
        $quote?->update(['status' => 'sold', 'sale_id' => $sale->id]);
        $promised = $data['instalments'][0]['due_on'] ?? $data['due_date'] ?? null;
        if ($customer && $due->isPositive() && filled($promised)) {
            $customer->update(['due_date' => $promised]);
        }

        return $sale;
    }

    /** Cancels a sale with a linked opposite entry. Both records stay visible. */
    public function reverse(Sale $sale, string $reason): Sale
    {
        return DB::transaction(function () use ($sale, $reason) {
            $sale = Sale::whereKey($sale->id)->lockForUpdate()->firstOrFail();
            if ($sale->status !== 'posted') {
                throw new DomainRuleException('already_reversed', 'This sale is already cancelled.', 409);
            }
            $this->context->assertHere($sale->branch_id);

            if ($sale->returns()->exists()) {
                throw new DomainRuleException('has_returns', 'Goods from this sale were already returned.', 409);
            }

            $items = $sale->items()->whereNotNull('variant_id')->get();
            $rows = $items->isEmpty() ? [] : $this->stock->lock($items->pluck('variant_id')->all());
            $original = JournalEntry::where('source_type', 'Sale')->where('source_id', $sale->id)->firstOrFail();
            $journal = $this->ledger->reverse($original, 'sale_reversal', $reason);

            foreach ($items->groupBy('variant_id') as $id => $group) {
                $this->stock->move(
                    $rows[$id], 'sale_reversal',
                    $group->reduce(fn ($sum, $i) => $sum->plus($i->quantity), Decimal::of(0)),
                    Decimal::sum($group->pluck('cost')), $journal, $reason,
                );
            }
            foreach ($items as $item) {
                $this->lots->putBack($item->id, Decimal::of($item->quantity), 'sale_reversal');
                $this->serials->takeBack($item, null, Serials::IN_STOCK);
            }
            foreach ($rows as $row) {
                $this->lots->fit($row);
            }
            foreach ($sale->payments()->where('direction', 'in')->get() as $payment) {
                Payment::create([
                    'journal_entry_id' => $journal->id,
                    'user_id' => auth()->id(),
                    'direction' => 'out',
                    'method' => $payment->method,
                    'amount' => $payment->amount,
                    'customer_id' => $payment->customer_id,
                    'sale_id' => $sale->id,
                    'occurred_at' => $journal->occurred_at,
                ]);
            }

            $sale->update(['status' => 'reversed', 'credit_note_number' => $sale->vat_invoice_number ? $this->forms->nextCreditNote($journal->occurred_at) : null]);
            Quote::where('sale_id', $sale->id)->update(['status' => 'open', 'sale_id' => null]);
            Delivery::where('sale_id', $sale->id)->whereIn('status', ['packed', 'sent'])->update(['status' => 'cancelled', 'closed_at' => now()]);
            $this->audit->record('sale.reversed', $sale, ['number' => $sale->number, 'total' => $sale->total, 'reason' => $reason]);

            return $sale;
        });
    }

    /**
     * Each line's VAT rate, its amount after its share of the invoice discount, and the VAT inside that amount.
     *
     * @return array{list<?string>, list<BigDecimal>, list<BigDecimal>}
     */
    private function vatOf(array $lines, BigDecimal $total): array
    {
        $shopRate = $this->context->tenant()->vat_rate;
        $net = Decimal::allocate($total, array_map(fn ($line) => $line['gross']->minus($line['discount']), $lines));
        $rates = array_map(fn ($line) => $shopRate === null ? null : $line['variant']?->product->vat_rate ?? $shopRate, $lines);
        $vats = array_map(fn ($rate, $amount) => $amount->multipliedBy($rate ?? 0)->dividedBy(Decimal::of($rate)->plus(100), 2, RoundingMode::HalfUp), $rates, $net);

        return [$rates, $net, $vats];
    }

    /** The parts must add up to what is owed, in the order they fall due. */
    private function checkInstalments(array $parts, $due): void
    {
        if (! $parts) {
            return;
        }
        $dates = array_column($parts, 'due_on');
        $sorted = $dates;
        sort($sorted);
        if (! Decimal::sum(array_column($parts, 'amount'))->isEqualTo($due) || $sorted !== $dates) {
            throw new DomainRuleException('instalments_do_not_add_up', 'The instalments do not add up to the due.', 422, ['due' => (string) $due]);
        }
    }

    /** The till's clock is used within reason. A wrong clock must not move a sale into another month unnoticed. */
    private function soldAt(string $claimed, CarbonInterface $now, array &$flags): CarbonInterface
    {
        $time = CarbonImmutable::parse($claimed)->utc();
        if ($time->greaterThan($now->copy()->addMinutes(5)) || $time->lessThan($now->copy()->subDays(self::OFFLINE_DAYS))) {
            $flags[] = ['code' => 'wrong_clock', 'claimed' => $time->toJSON()];

            return $now;
        }

        return $time->greaterThan($now) ? $now : $time;
    }

    /** A customer first met while offline. The mobile number decides who it is, so nobody is added twice. */
    private function newCustomer(?array $data): ?string
    {
        if (! $data) {
            return null;
        }
        $this->context->authorize(Permission::ManageCustomers);

        return Customer::where('phone', $data['phone'])->value('id')
            ?? Customer::createOrFirst(['phone' => $data['phone']], ['name' => $data['name']])->id;
    }

    private function checkDiscountLimit($discount, $subtotal, callable $refuse): void
    {
        if ($discount->isZero() || $this->context->can(Permission::DiscountFreely)) {
            return;
        }
        $limit = $this->context->tenant()->cashier_discount_limit;
        $allowed = $subtotal->multipliedBy($limit)->dividedBy(100, 2, RoundingMode::Down);
        if ($discount->isGreaterThan($allowed)) {
            $refuse(new DomainRuleException('discount_over_limit', "Your discount limit is {$limit}%.", 403, [
                'limit_percent' => $limit, 'allowed' => (string) $allowed,
            ]), ['given' => (string) $discount]);
        }
    }

    /** Only cash can be handed over in excess; the extra is change and never enters the drawer total. */
    private function settle(array $input, $total): array
    {
        $payments = [];
        $nonCash = Decimal::money(0);
        $cash = Decimal::money(0);
        foreach ($input as $payment) {
            $method = PaymentMethod::from($payment['method']);
            $amount = Decimal::money($payment['amount']);
            if ($amount->isZero()) {
                continue;
            }
            if ($method === PaymentMethod::Cash) {
                $cash = $cash->plus($amount);
            } else {
                $nonCash = $nonCash->plus($amount);
                $payments[] = ['method' => $method, 'amount' => $amount, 'reference' => $payment['reference'] ?? null];
            }
        }
        if ($nonCash->isGreaterThan($total)) {
            throw new DomainRuleException('payment_too_large', 'A mobile or bank payment is larger than the bill.');
        }

        $cashNeeded = $total->minus($nonCash);
        $cashKept = $cash->isGreaterThan($cashNeeded) ? $cashNeeded : $cash;
        if (! $cashKept->isZero()) {
            $payments[] = ['method' => PaymentMethod::Cash, 'amount' => $cashKept, 'reference' => null];
        }

        return [$payments, $nonCash->plus($cashKept), $cash->minus($cashKept)];
    }

    private function customerFor(array $data, $due, callable $refuse): ?Customer
    {
        $customerId = $data['customer_id'] ?? $this->newCustomer($data['new_customer'] ?? null);
        if (! $customerId) {
            if ($due->isPositive()) {
                throw new DomainRuleException('customer_required', 'Choose a customer to sell on credit.');
            }

            return null;
        }

        // Locked so two credit sales at once cannot both pass the limit.
        $customer = Customer::whereKey($customerId)->lockForUpdate()->first()
            ?? throw new DomainRuleException('customer_not_found', 'The customer was not found.', 404);
        if ($due->isPositive() && $customer->credit_limit !== null && ! $this->context->can(Permission::ExceedCreditLimit)) {
            $balance = $this->ledger->customerBalance($customer->id);
            if ($balance->plus($due)->isGreaterThan($customer->credit_limit)) {
                $refuse(new DomainRuleException('credit_limit_exceeded', 'This sale is above the customer\'s credit limit.', 403, [
                    'limit' => $customer->credit_limit, 'balance' => (string) $balance,
                ]));
            }
        }

        return $customer;
    }
}
