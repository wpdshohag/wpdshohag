<?php

namespace App\Services;

use App\Enums\Account;
use App\Enums\PaymentMethod;
use App\Exceptions\DomainRuleException;
use App\Models\Branch;
use App\Models\CashCount;
use App\Models\CashMove;
use App\Models\JournalEntry;
use App\Models\LedgerEntry;
use App\Models\Payment;
use App\Support\Decimal;
use App\Support\TenantContext;
use Brick\Math\BigDecimal;
use Illuminate\Support\Facades\DB;

/** Money that moves without a sale or an expense, and the count at the end of the day. */
final class CashService
{
    public function __construct(private TenantContext $context, private Documents $documents, private Ledger $ledger, private Audit $audit) {}

    /** The owner puts money in or takes it out, or money changes place. None of these is profit or loss. */
    public function move(array $data): CashMove
    {
        return $this->documents->once(CashMove::class, $data['client_id'], $data, function (string $hash) use ($data) {
            $amount = Decimal::money($data['amount']);
            $method = PaymentMethod::from($data['method']);
            $to = $data['kind'] === 'transfer' ? PaymentMethod::from($data['to_method']) : null;
            $move = CashMove::create($this->document($data, $hash, 'cash_move', 'C') + [
                'kind' => $data['kind'], 'amount' => (string) $amount, 'method' => $method, 'to_method' => $to, 'to_branch_id' => $data['to_branch_id'] ?? null, 'note' => $data['note'] ?? null,
            ]);
            if ($data['kind'] === 'to_branch') {
                $this->sendToBranch($move, $amount);

                return $move;
            }
            [$debit, $credit] = match ($data['kind']) {
                'owner_in' => [$method->account(), Account::OwnerEquity],
                'owner_out' => [Account::OwnerEquity, $method->account()],
                'vat_paid' => [Account::Vat, $method->account()],
                'transfer' => [$to->account(), $method->account()],
            };
            $journal = $this->ledger->post($data['kind'], [Ledger::debit($debit, $amount), Ledger::credit($credit, $amount)], $move->occurred_at, $move, $data['note'] ?? null);
            if ($data['kind'] !== 'owner_in') {
                $this->payment($journal, 'out', $method, $amount);
            }
            if (in_array($data['kind'], ['owner_in', 'transfer'], true)) {
                $this->payment($journal, 'in', $to ?? $method, $amount);
            }

            return $move;
        });
    }

    /** Cash carried to another branch leaves one box and enters the other. */
    private function sendToBranch(CashMove $move, BigDecimal $amount): void
    {
        $to = Branch::whereKey($move->to_branch_id)->where('is_active', true)->first();
        if (! $to || $to->id === $move->branch_id) {
            throw new DomainRuleException('branch_not_available', 'Choose another branch.', 422);
        }
        if ($amount->isGreaterThan($has = $this->balance(PaymentMethod::Cash))) {
            throw new DomainRuleException('not_enough_cash', 'There is less cash in the box.', 409, ['balance' => (string) $has]);
        }
        $out = $this->ledger->post('cash_sent', [Ledger::debit(Account::Transit, $amount), Ledger::credit(Account::Cash, $amount)], $move->occurred_at, $move, $to->name);
        $in = $this->ledger->post('cash_arrived', [Ledger::debit(Account::Cash, $amount), Ledger::credit(Account::Transit, $amount)], $move->occurred_at, $move, $this->context->branch()->name, branchId: $to->id);
        $this->payment($out, 'out', PaymentMethod::Cash, $amount);
        $this->payment($in, 'in', PaymentMethod::Cash, $amount);
    }

    /** Sets the cash box to what was counted. The difference is shown in profit and loss, never hidden. */
    public function count(array $data): CashCount
    {
        return $this->documents->once(CashCount::class, $data['client_id'], $data, function (string $hash) use ($data) {
            DB::select('SELECT pg_advisory_xact_lock(hashtext(?))', ['cash-count'.$this->context->branch()->id]);
            $expected = $this->balance(PaymentMethod::Cash);
            if (! $expected->isEqualTo($data['expected'])) {
                throw new DomainRuleException('cash_changed', 'Money moved while you were counting.', 409, ['balance' => (string) $expected]);
            }
            $counted = Decimal::money($data['counted']);
            $difference = $counted->minus($expected);
            $count = CashCount::create($this->document($data, $hash, 'cash_count', 'D') + [
                'expected' => (string) $expected, 'counted' => (string) $counted, 'difference' => (string) $difference, 'note' => $data['note'] ?? null,
            ]);
            if (! $difference->isZero()) {
                $journal = $this->ledger->post('cash_difference', [
                    Ledger::debit(Account::Cash, $difference),
                    Ledger::credit(Account::CashDifference, $difference),
                ], $count->occurred_at, $count, $data['note'] ?? null);
                $this->payment($journal, $difference->isPositive() ? 'in' : 'out', PaymentMethod::Cash, $difference->abs());
            }
            $this->audit->record('cash.counted', $count, ['expected' => $count->expected, 'counted' => $count->counted, 'note' => $count->note]);

            return $count;
        });
    }

    /** The cash box is the open branch's own. The other accounts are the shop's. */
    public function balance(PaymentMethod $method): BigDecimal
    {
        return Decimal::money(LedgerEntry::where('account', $method->account()->value)
            ->when($method === PaymentMethod::Cash, fn ($q) => $q->whereIn('journal_entry_id', JournalEntry::where('branch_id', $this->context->branch()->id)->select('id')))
            ->selectRaw('coalesce(sum(debit - credit), 0) AS balance')->value('balance'));
    }

    private function document(array $data, string $hash, string $kind, string $prefix): array
    {
        return [
            'branch_id' => $this->context->branch()->id, 'user_id' => auth()->id(), 'client_id' => $data['client_id'], 'client_hash' => $hash,
            'number' => $this->documents->nextNumber($kind, $prefix), 'occurred_at' => now(),
        ];
    }

    private function payment(JournalEntry $journal, string $direction, PaymentMethod $method, BigDecimal $amount): void
    {
        Payment::create(['journal_entry_id' => $journal->id, 'user_id' => auth()->id(), 'direction' => $direction, 'method' => $method, 'amount' => (string) $amount, 'occurred_at' => $journal->occurred_at]);
    }
}
