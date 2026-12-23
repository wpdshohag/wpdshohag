<?php

namespace App\Services;

use App\Enums\Account;
use App\Enums\PaymentMethod;
use App\Exceptions\DomainRuleException;
use App\Models\Customer;
use App\Models\Expense;
use App\Models\JournalEntry;
use App\Models\Payment;
use App\Models\ProductVariant;
use App\Models\StockLot;
use App\Models\Supplier;
use App\Support\Decimal;
use App\Support\TenantContext;
use Brick\Math\BigDecimal;
use Illuminate\Support\Facades\DB;

/** Baki collection, supplier payment, expenses, opening balances and stock counts. */
final class MoneyService
{
    public function __construct(
        private TenantContext $context,
        private Documents $documents,
        private Stock $stock,
        private Ledger $ledger,
        private Audit $audit,
        private Lots $lots,
    ) {}

    /** Money received from a customer. Anything above the due needs an explicit yes and becomes an advance. */
    public function collect(Customer $customer, array $data): Payment
    {
        return $this->documents->once(Payment::class, $data['client_id'], $data + ['customer' => $customer->id], function (string $hash) use ($customer, $data) {
            $customer = Customer::whereKey($customer->id)->lockForUpdate()->firstOrFail();
            $amount = Decimal::money($data['amount']);
            $this->checkAdvance($amount, $this->ledger->customerBalance($customer->id), $data);
            $method = PaymentMethod::from($data['method']);
            $journal = $this->ledger->post('collection', [
                Ledger::debit($method->account(), $amount),
                Ledger::credit(Account::Receivable, $amount, $customer->id),
            ], now(), $customer, $data['note'] ?? null);

            if (! $this->ledger->customerBalance($customer->id)->isPositive()) {
                $customer->update(['due_date' => null]);
            } elseif (array_key_exists('due_date', $data)) {
                $customer->update(['due_date' => $data['due_date']]);
            }

            return $this->payment($journal, 'in', $method, $amount, $data, $hash, ['customer_id' => $customer->id, 'plan_sale_id' => $data['plan_sale_id'] ?? null]);
        });
    }

    public function paySupplier(Supplier $supplier, array $data): Payment
    {
        return $this->documents->once(Payment::class, $data['client_id'], $data + ['supplier' => $supplier->id], function (string $hash) use ($supplier, $data) {
            Supplier::whereKey($supplier->id)->lockForUpdate()->firstOrFail();
            $amount = Decimal::money($data['amount']);
            $this->checkAdvance($amount, $this->ledger->supplierBalance($supplier->id), $data);
            $method = PaymentMethod::from($data['method']);
            $journal = $this->ledger->post('supplier_payment', [
                Ledger::debit(Account::Payable, $amount, supplierId: $supplier->id),
                Ledger::credit($method->account(), $amount),
            ], now(), $supplier, $data['note'] ?? null);

            return $this->payment($journal, 'out', $method, $amount, $data, $hash, ['supplier_id' => $supplier->id]);
        });
    }

    public function expense(array $data): Expense
    {
        return $this->documents->once(Expense::class, $data['client_id'], $data, function (string $hash) use ($data) {
            $method = PaymentMethod::from($data['method']);
            $amount = Decimal::money($data['amount']);
            $expense = Expense::create([
                'branch_id' => $this->context->branch()->id,
                'user_id' => auth()->id(),
                'client_id' => $data['client_id'],
                'client_hash' => $hash,
                'number' => $this->documents->nextNumber('expense', 'E'),
                'category' => $data['category'],
                'amount' => (string) $amount,
                'method' => $method,
                'note' => $data['note'] ?? null,
                'status' => 'posted',
                'occurred_at' => now(),
            ]);
            $journal = $this->ledger->post('expense', [
                Ledger::debit(Account::Expense, $amount),
                Ledger::credit($method->account(), $amount),
            ], $expense->occurred_at, $expense, $data['note'] ?? null);
            $this->payment($journal, 'out', $method, $amount, [], null, ['expense_id' => $expense->id]);

            return $expense;
        });
    }

    public function reverseExpense(Expense $expense, string $reason): Expense
    {
        return DB::transaction(function () use ($expense, $reason) {
            $expense = Expense::whereKey($expense->id)->lockForUpdate()->firstOrFail();
            if ($expense->status !== 'posted') {
                throw new DomainRuleException('already_reversed', 'This expense is already cancelled.', 409);
            }
            $this->context->assertHere($expense->branch_id);
            $original = JournalEntry::where('source_type', 'Expense')->where('source_id', $expense->id)->firstOrFail();
            $journal = $this->ledger->reverse($original, 'expense_reversal', $reason);
            $this->payment($journal, 'in', $expense->method, Decimal::money($expense->amount), [], null, ['expense_id' => $expense->id]);
            $expense->update(['status' => 'reversed']);
            $this->audit->record('expense.reversed', $expense, ['number' => $expense->number, 'amount' => $expense->amount, 'reason' => $reason]);

            return $expense;
        });
    }

    public function openingCash(string $amount): void
    {
        $this->opening(Account::Cash, Decimal::money($amount));
    }

    public function openingDue(Customer $customer, string $amount): void
    {
        $this->opening(Account::Receivable, Decimal::money($amount), customer: $customer);
    }

    public function openingPayable(Supplier $supplier, string $amount): void
    {
        $value = Decimal::money($amount);
        if (! $value->isZero()) {
            $this->ledger->post('opening', [
                Ledger::debit(Account::OpeningEquity, $value),
                Ledger::credit(Account::Payable, $value, supplierId: $supplier->id),
            ], now(), $supplier);
        }
    }

    public function openingStock(ProductVariant $variant, string $quantity, string $unitCost, ?string $expiresOn = null, ?string $batchNo = null): void
    {
        $quantity = Decimal::of($quantity);
        if ($quantity->isZero()) {
            return;
        }
        $value = Decimal::money($quantity->multipliedBy($unitCost));
        $row = $this->stock->lock([$variant->id])[$variant->id];
        $journal = $this->ledger->post('opening', [
            Ledger::debit(Account::Inventory, $value),
            Ledger::credit(Account::OpeningEquity, $value),
        ], now(), $variant);
        $this->stock->move($row, 'opening', $quantity, $value, $journal);
        if ($expiresOn) {
            $this->lots->receive($row, $quantity, $expiresOn, $batchNo, 'opening');
        }
    }

    /** Writes an expiry date on goods already on the shelf. */
    public function dateStock(ProductVariant $variant, string $quantity, string $expiresOn, ?string $batchNo): StockLot
    {
        return DB::transaction(function () use ($variant, $quantity, $expiresOn, $batchNo) {
            $row = $this->stock->lock([$variant->id])[$variant->id];
            $undated = $this->lots->undated($row);
            if (Decimal::of($quantity)->isGreaterThan($undated)) {
                throw new DomainRuleException('more_than_undated', 'There is less stock without a date.', 409, ['available' => (string) $undated]);
            }

            return $this->lots->receive($row, Decimal::of($quantity), $expiresOn, $batchNo, 'dated');
        });
    }

    /** The date was wrong. The goods stay, without a date. */
    public function undateLot(StockLot $lot): void
    {
        $this->context->assertHere($lot->branch_id);
        DB::transaction(function () use ($lot) {
            $this->stock->lock([$lot->variant_id]);
            $lot->refresh();
            $this->lots->remove($lot, Decimal::of($lot->quantity), 'undated');
        });
    }

    /** Expired or spoiled goods leave the shelf as a loss. */
    public function discardLot(StockLot $lot, string $quantity, string $reason): void
    {
        $this->context->assertHere($lot->branch_id);
        DB::transaction(function () use ($lot, $quantity, $reason) {
            $row = $this->stock->lock([$lot->variant_id])[$lot->variant_id];
            $lot->refresh();
            $amount = Decimal::of($quantity);
            $this->lots->remove($lot, $amount, 'discard');
            $value = $this->stock->costOf($row, $amount);
            $journal = $this->ledger->post('stock_discard', [
                Ledger::debit(Account::StockLoss, $value),
                Ledger::credit(Account::Inventory, $value),
            ], now(), $lot->variant, $reason);
            $this->stock->move($row, 'discard', $amount->negated(), $value->negated(), $journal, $reason);
            $this->audit->record('stock.discarded', $lot->variant, ['name' => trim($lot->variant->product->name.' '.$lot->variant->label), 'quantity' => (string) $amount->strippedOfTrailingZeros(), 'value' => (string) $value, 'reason' => $reason]);
        });
    }

    /** Sets stock to a counted quantity. The difference posts as stock gain or loss, with a reason. */
    public function countStock(ProductVariant $variant, string $counted, string $reason): void
    {
        DB::transaction(function () use ($variant, $counted, $reason) {
            $row = $this->stock->lock([$variant->id])[$variant->id];
            $before = $row->quantity;
            $difference = Decimal::of($counted)->minus($before);
            if ($difference->isZero()) {
                return;
            }
            $onHand = Decimal::of($before);
            $value = match (true) {
                $difference->isNegative() => $this->stock->costOf($row, $difference->negated())->negated(),
                $onHand->isNegative() && Decimal::of($counted)->isZero() => Decimal::of($row->value)->negated(),
                default => Decimal::money($difference->multipliedBy($row->last_unit_cost)),
            };
            $journal = $this->ledger->post('stock_count', [
                Ledger::debit(Account::Inventory, $value),
                Ledger::credit(Account::StockLoss, $value),
            ], now(), $variant, $reason);
            $this->stock->move($row, 'adjustment', $difference, $value, $journal, $reason);
            $this->audit->record('stock.counted', $variant, ['from' => $before, 'to' => $counted, 'reason' => $reason]);
        });
    }

    private function opening(Account $account, BigDecimal $amount, ?Customer $customer = null): void
    {
        if (! $amount->isZero()) {
            $this->ledger->post('opening', [
                Ledger::debit($account, $amount, $customer?->id),
                Ledger::credit(Account::OpeningEquity, $amount),
            ], now(), $customer);
        }
    }

    private function checkAdvance(BigDecimal $amount, BigDecimal $balance, array $data): void
    {
        if ($amount->isGreaterThan($balance) && ! ($data['allow_advance'] ?? false)) {
            throw new DomainRuleException('more_than_due', 'The amount is more than the due.', 409, ['due' => (string) $balance]);
        }
    }

    private function payment(JournalEntry $journal, string $direction, PaymentMethod $method, BigDecimal $amount, array $data, ?string $hash, array $links): Payment
    {
        return Payment::create($links + [
            'journal_entry_id' => $journal->id,
            'user_id' => auth()->id(),
            'client_id' => $data['client_id'] ?? null,
            'client_hash' => $hash,
            'direction' => $direction,
            'method' => $method,
            'amount' => (string) $amount,
            'reference' => $data['reference'] ?? null,
            'occurred_at' => $journal->occurred_at,
        ]);
    }
}
