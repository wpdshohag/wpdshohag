<?php

namespace App\Services;

use App\Enums\Account;
use App\Models\JournalEntry;
use App\Models\LedgerEntry;
use App\Support\Decimal;
use App\Support\TenantContext;
use Brick\Math\BigDecimal;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Model;
use LogicException;

/** The only writer of journal and ledger rows. */
final class Ledger
{
    public function __construct(private TenantContext $context) {}

    public static function debit(Account $account, BigDecimal|string $amount, ?string $customerId = null, ?string $supplierId = null): array
    {
        return ['account' => $account, 'amount' => Decimal::money($amount), 'customer_id' => $customerId, 'supplier_id' => $supplierId];
    }

    public static function credit(Account $account, BigDecimal|string $amount, ?string $customerId = null, ?string $supplierId = null): array
    {
        $line = self::debit($account, $amount, $customerId, $supplierId);
        $line['amount'] = $line['amount']->negated();

        return $line;
    }

    /** @param list<array{account: Account, amount: BigDecimal, customer_id: ?string, supplier_id: ?string}> $lines */
    public function post(string $type, array $lines, CarbonInterface $at, ?Model $source = null, ?string $memo = null, ?string $reverses = null, ?string $branchId = null): JournalEntry
    {
        if (! Decimal::sum(array_column($lines, 'amount'))->isZero()) {
            throw new LogicException("Unbalanced {$type} entry.");
        }

        $entry = JournalEntry::create([
            'branch_id' => $branchId ?? $this->context->branch()->id,
            'user_id' => auth()->id(),
            'type' => $type,
            'source_type' => $source ? class_basename($source) : null,
            'source_id' => $source?->getKey(),
            'reverses_id' => $reverses,
            'memo' => $memo,
            'occurred_at' => $at,
        ]);

        foreach ($lines as $line) {
            if ($line['amount']->isZero()) {
                continue;
            }
            LedgerEntry::create([
                'journal_entry_id' => $entry->id,
                'account' => $line['account']->value,
                'customer_id' => $line['customer_id'],
                'supplier_id' => $line['supplier_id'],
                'debit' => (string) ($line['amount']->isPositive() ? $line['amount'] : Decimal::money(0)),
                'credit' => (string) ($line['amount']->isNegative() ? $line['amount']->negated() : Decimal::money(0)),
            ]);
        }

        return $entry;
    }

    /** Posts the exact opposite of an entry, linked to it. An entry can be reversed once. */
    public function reverse(JournalEntry $original, string $type, ?string $memo): JournalEntry
    {
        $lines = $original->lines()->get()->map(fn (LedgerEntry $line) => [
            'account' => Account::from($line->account),
            'amount' => Decimal::of($line->credit)->minus($line->debit),
            'customer_id' => $line->customer_id,
            'supplier_id' => $line->supplier_id,
        ])->all();

        return $this->post($type, $lines, now(), memo: $memo, reverses: $original->id, branchId: $original->branch_id);
    }

    public function customerBalance(string $customerId): BigDecimal
    {
        return Decimal::money(LedgerEntry::where('account', Account::Receivable->value)
            ->where('customer_id', $customerId)->selectRaw('coalesce(sum(debit - credit), 0) as balance')->value('balance'));
    }

    public function supplierBalance(string $supplierId): BigDecimal
    {
        return Decimal::money(LedgerEntry::where('account', Account::Payable->value)
            ->where('supplier_id', $supplierId)->selectRaw('coalesce(sum(credit - debit), 0) as balance')->value('balance'));
    }
}
