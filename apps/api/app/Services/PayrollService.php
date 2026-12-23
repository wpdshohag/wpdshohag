<?php

namespace App\Services;

use App\Enums\Account;
use App\Enums\PaymentMethod;
use App\Exceptions\DomainRuleException;
use App\Models\JournalEntry;
use App\Models\PayEntry;
use App\Models\Payment;
use App\Models\Worker;
use App\Support\Decimal;
use App\Support\TenantContext;
use Brick\Math\BigDecimal;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Wages. A salary is a cost of the month it was earned in, whenever it is paid. What is earned and not paid is a
 * debt of the shop, and what is paid before it is earned is an advance that the next salary takes back.
 */
final class PayrollService
{
    public function __construct(private TenantContext $context, private Documents $documents, private Ledger $ledger, private ReportService $reports, private CommissionService $commission, private Audit $audit) {}

    /** @param array{client_id: string, kind: string, amount: string, month?: ?string, method?: ?string, note?: ?string, allow_advance?: ?bool} $data */
    public function write(Worker $worker, array $data): PayEntry
    {
        return $this->documents->once(PayEntry::class, $data['client_id'], array_diff_key($data, ['allow_advance' => 0]) + ['worker' => $worker->id], function (string $hash) use ($worker, $data) {
            $worker = Worker::whereKey($worker->id)->lockForUpdate()->firstOrFail();
            $amount = Decimal::money($data['amount']);
            $isPayment = $data['kind'] === 'payment';
            $method = $isPayment ? PaymentMethod::from($data['method']) : null;
            $month = $data['kind'] === 'salary' ? $this->month($worker, $data['month']) : null;
            if ($isPayment && ! ($data['allow_advance'] ?? false) && $amount->isGreaterThan($owed = $this->balance($worker->id))) {
                throw new DomainRuleException('more_than_earned', 'This is more than the wages owed.', 409, ['owed' => (string) $owed]);
            }
            if ($data['kind'] === 'commission' && ! $amount->isEqualTo($due = $this->commission->due(collect([$worker->id]))[$worker->id])) {
                throw new DomainRuleException('commission_changed', "The commission of {$worker->name} has changed.", 409, ['name' => $worker->name, 'due' => (string) $due]);
            }
            $zone = $this->context->tenant()->timezone;
            $monthEnd = $month ? CarbonImmutable::parse($month, $zone)->endOfMonth()->utc() : null;
            $at = $monthEnd && $monthEnd->isPast() ? $monthEnd : now();
            // The cost belongs where the person works. Cash can only leave the box that is open.
            $branch = $isPayment ? $this->context->branch()->id : ($worker->branch_id ?? $this->context->branch()->id);

            $entry = PayEntry::create([
                'branch_id' => $branch, 'user_id' => auth()->id(), 'client_id' => $data['client_id'], 'client_hash' => $hash,
                'number' => $this->documents->nextNumber('pay_entry', 'W'), 'worker_id' => $worker->id, 'kind' => $data['kind'], 'month' => $month,
                'amount' => (string) $amount, 'method' => $method, 'note' => $data['note'] ?? null, 'status' => 'posted', 'occurred_at' => $at,
            ]);
            [$type, $debit, $credit] = match ($data['kind']) {
                'salary', 'commission', 'bonus' => ['wages_earned', Account::Expense, Account::Wages],
                'deduction' => ['wages_cut', Account::Wages, Account::Expense],
                'payment' => ['wages_paid', Account::Wages, $method?->account()],
            };
            $journal = $this->ledger->post($type, [Ledger::debit($debit, $amount), Ledger::credit($credit, $amount)], $at, $entry, $worker->name, branchId: $branch);
            if ($isPayment) {
                $this->payment($journal, 'out', $method, $amount);
            }

            return $entry;
        });
    }

    /**
     * Writes one month's salaries and the commissions earned so far, for everyone named or for none of them.
     *
     * @param  list<array{client_id: string, worker_id: string, kind?: string, amount: string, note?: ?string}>  $people
     */
    public function run(string $month, array $people): int
    {
        return DB::transaction(function () use ($month, $people) {
            foreach ($people as $person) {
                $worker = $this->workers()->whereKey($person['worker_id'])->first() ?? throw new DomainRuleException('worker_not_found', 'This person was not found.', 404);
                $this->write($worker, ['client_id' => $person['client_id'], 'kind' => $person['kind'] ?? 'salary', 'month' => $month, 'amount' => $person['amount'], 'note' => $person['note'] ?? null]);
            }

            return count($people);
        });
    }

    public function reverse(PayEntry $entry, string $reason): PayEntry
    {
        return DB::transaction(function () use ($entry, $reason) {
            $entry = PayEntry::with('worker')->whereKey($entry->id)->lockForUpdate()->firstOrFail();
            if ($entry->status !== 'posted') {
                throw new DomainRuleException('already_reversed', 'This is already cancelled.', 409);
            }
            if ($entry->kind === 'payment') {
                $this->context->assertHere($entry->branch_id);
            }
            $original = JournalEntry::where('source_type', 'PayEntry')->where('source_id', $entry->id)->firstOrFail();
            $journal = $this->ledger->reverse($original, 'wages_undone', $entry->worker->name.': '.$reason);
            if ($entry->kind === 'payment') {
                $this->payment($journal, 'in', $entry->method, Decimal::money($entry->amount));
            }
            $entry->update(['status' => 'reversed']);
            $this->audit->record('pay.reversed', $entry, ['number' => $entry->number, 'name' => $entry->worker->name, 'kind' => $entry->kind, 'amount' => $entry->amount, 'reason' => $reason]);

            return $entry;
        });
    }

    /** People this member may see: those of their own branch, or everyone. */
    public function workers()
    {
        return Worker::query()->when(! $this->context->everyBranch(), fn ($q) => $q->where('branch_id', $this->context->branch()->id));
    }

    /** Owed to the worker. Below zero it is an advance. */
    public function balance(string $workerId): BigDecimal
    {
        return Decimal::money(PayEntry::where('worker_id', $workerId)->where('status', 'posted')->selectRaw(PayEntry::BALANCE.' AS balance')->value('balance'));
    }

    private function month(Worker $worker, string $month): string
    {
        if ($month > substr($this->reports->today(), 0, 7)) {
            throw new DomainRuleException('month_not_started', 'This month has not started yet.', 422);
        }
        if (PayEntry::where('worker_id', $worker->id)->where('kind', 'salary')->where('status', 'posted')->where('month', "{$month}-01")->exists()) {
            throw new DomainRuleException('salary_written', "The salary of {$worker->name} for this month is already written.", 409, ['name' => $worker->name]);
        }

        return "{$month}-01";
    }

    private function payment(JournalEntry $journal, string $direction, PaymentMethod $method, BigDecimal $amount): void
    {
        Payment::create(['journal_entry_id' => $journal->id, 'user_id' => auth()->id(), 'direction' => $direction, 'method' => $method, 'amount' => (string) $amount, 'occurred_at' => $journal->occurred_at]);
    }
}
