<?php

namespace App\Services;

use App\Enums\Account;
use App\Enums\PaymentMethod;
use App\Enums\Permission;
use App\Exceptions\DomainRuleException;
use App\Models\Customer;
use App\Models\JournalEntry;
use App\Models\Payment;
use App\Models\ProductVariant;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Support\Decimal;
use App\Support\TenantContext;
use Brick\Math\RoundingMode;
use Illuminate\Support\Facades\DB;

final class SaleService
{
    public function __construct(
        private TenantContext $context,
        private Documents $documents,
        private Stock $stock,
        private Ledger $ledger,
        private Audit $audit,
    ) {}

    /**
     * Records a sale with its payments, Baki, stock and ledger lines, or nothing at all.
     *
     * @param  array{client_id: string, customer_id?: ?string, invoice_discount?: string,
     *     items: list<array{variant_id: string, quantity: string, unit_price: string, discount?: string}>,
     *     payments?: list<array{method: string, amount: string, reference?: ?string}>}  $data
     */
    public function create(array $data): Sale
    {
        return $this->documents->once(Sale::class, $data['client_id'], $data, fn (string $hash) => $this->post($data, $hash));
    }

    private function post(array $data, string $hash): Sale
    {
        $variants = ProductVariant::with('product')
            ->whereIn('id', array_column($data['items'], 'variant_id'))->get()->keyBy('id');

        $lines = [];
        foreach ($data['items'] as $item) {
            $variant = $variants->get($item['variant_id']);
            if (! $variant || $variant->product->trashed() || ! $variant->product->is_active) {
                throw new DomainRuleException('product_unavailable', 'A product in this sale is no longer sold.', 409, ['variant_id' => $item['variant_id']]);
            }
            $price = Decimal::money($item['unit_price']);
            if (! $price->isEqualTo($variant->sale_price)) {
                throw new DomainRuleException('price_changed', "The price of {$variant->product->name} has changed.", 409, [
                    'variant_id' => $variant->id, 'name' => $variant->product->name, 'price' => $variant->sale_price,
                ]);
            }
            $quantity = Decimal::of($item['quantity']);
            $gross = Decimal::money($price->multipliedBy($quantity));
            $discount = Decimal::money($item['discount'] ?? 0);
            if ($discount->isGreaterThan($gross)) {
                throw new DomainRuleException('discount_too_large', 'A discount is larger than the price.');
            }
            $lines[] = compact('variant', 'price', 'quantity', 'gross', 'discount');
        }

        $subtotal = Decimal::sum(array_column($lines, 'gross'));
        $itemDiscount = Decimal::sum(array_column($lines, 'discount'));
        $invoiceDiscount = Decimal::money($data['invoice_discount'] ?? 0);
        $total = $subtotal->minus($itemDiscount)->minus($invoiceDiscount);
        if ($total->isNegative()) {
            throw new DomainRuleException('discount_too_large', 'A discount is larger than the price.');
        }
        $this->checkDiscountLimit($itemDiscount->plus($invoiceDiscount), $subtotal);

        [$payments, $paid, $change] = $this->settle($data['payments'] ?? [], $total);
        $due = $total->minus($paid);
        $customer = $this->customerFor($data['customer_id'] ?? null, $due);

        $rows = $this->stock->lock($variants->keys()->all());
        $wanted = [];
        foreach ($lines as &$line) {
            $id = $line['variant']->id;
            $wanted[$id] = ($wanted[$id] ?? Decimal::of(0))->plus($line['quantity']);
            if (! $this->context->tenant()->allow_negative_stock) {
                $this->stock->assertAvailable($rows[$id], $wanted[$id], $line['variant']->product->name);
            }
        }
        unset($line);

        // One stock movement per product, with its cost shared across repeated lines.
        $costs = [];
        foreach ($wanted as $id => $quantity) {
            $costs[$id] = $this->stock->costOf($rows[$id], $quantity);
        }
        $lineCosts = [];
        foreach ($costs as $id => $cost) {
            $indexes = array_keys(array_filter($lines, fn ($line) => $line['variant']->id === $id));
            $shares = Decimal::allocate($cost, array_map(fn ($i) => $lines[$i]['quantity'], $indexes));
            foreach ($indexes as $position => $index) {
                $lineCosts[$index] = $shares[$position];
            }
        }
        $cost = Decimal::sum($costs);
        $now = now();

        $sale = Sale::create([
            'branch_id' => $this->context->branch()->id,
            'user_id' => auth()->id(),
            'client_id' => $data['client_id'],
            'client_hash' => $hash,
            'number' => $this->documents->nextNumber('sale', 'S'),
            'customer_id' => $customer?->id,
            'subtotal' => (string) $subtotal,
            'item_discount' => (string) $itemDiscount,
            'invoice_discount' => (string) $invoiceDiscount,
            'total' => (string) $total,
            'paid' => (string) $paid,
            'due' => (string) $due,
            'change' => (string) $change,
            'cost' => (string) $cost,
            'status' => 'posted',
            'occurred_at' => $now,
        ]);

        foreach ($lines as $index => $line) {
            $variant = $line['variant'];
            SaleItem::create([
                'sale_id' => $sale->id,
                'variant_id' => $variant->id,
                'name' => trim($variant->product->name.' '.$variant->label),
                'unit' => $variant->product->unit,
                'quantity' => (string) $line['quantity'],
                'unit_price' => (string) $line['price'],
                'discount' => (string) $line['discount'],
                'line_total' => (string) $line['gross']->minus($line['discount']),
                'cost' => (string) $lineCosts[$index],
            ]);
        }

        $journalLines = [
            Ledger::credit(Account::Sales, $subtotal),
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
        $journal = $this->ledger->post('sale', $journalLines, $now, $sale);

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
                'occurred_at' => $now,
            ]);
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

            $items = $sale->items()->get();
            $rows = $this->stock->lock($items->pluck('variant_id')->all());
            $original = JournalEntry::where('source_type', 'Sale')->where('source_id', $sale->id)->firstOrFail();
            $journal = $this->ledger->reverse($original, 'sale_reversal', $reason);

            foreach ($items->groupBy('variant_id') as $id => $group) {
                $this->stock->move(
                    $rows[$id], 'sale_reversal',
                    $group->reduce(fn ($sum, $i) => $sum->plus($i->quantity), Decimal::of(0)),
                    Decimal::sum($group->pluck('cost')), $journal, $reason,
                );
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

            $sale->update(['status' => 'reversed']);
            $this->audit->record('sale.reversed', $sale, ['number' => $sale->number, 'total' => $sale->total, 'reason' => $reason]);

            return $sale;
        });
    }

    private function checkDiscountLimit($discount, $subtotal): void
    {
        if ($discount->isZero() || $this->context->can(Permission::DiscountFreely)) {
            return;
        }
        $limit = $this->context->tenant()->cashier_discount_limit;
        $allowed = $subtotal->multipliedBy($limit)->dividedBy(100, 2, RoundingMode::Down);
        if ($discount->isGreaterThan($allowed)) {
            throw new DomainRuleException('discount_over_limit', "Your discount limit is {$limit}%.", 403, [
                'limit_percent' => $limit, 'allowed' => (string) $allowed,
            ]);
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

    private function customerFor(?string $customerId, $due): ?Customer
    {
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
                throw new DomainRuleException('credit_limit_exceeded', 'This sale is above the customer\'s credit limit.', 403, [
                    'limit' => $customer->credit_limit, 'balance' => (string) $balance,
                ]);
            }
        }

        return $customer;
    }
}
