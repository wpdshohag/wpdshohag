<?php

namespace App\Services;

use App\Exceptions\DomainRuleException;
use App\Models\Customer;
use App\Models\Instalment;
use App\Models\Payment;
use App\Support\Decimal;
use App\Support\TenantContext;
use Brick\Math\BigDecimal;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/** Baki that is paid in agreed parts. The ledger holds the debt; a plan only says when each part is due. */
final class InstalmentService
{
    public function __construct(private TenantContext $context, private MoneyService $money, private ReportService $reports) {}

    /** Every plan that still has something to pay, the most overdue first. */
    public function open(?string $customerId = null, ?string $saleId = null): Builder
    {
        $tenant = $this->context->tenant()->id;
        $today = $this->reports->today();
        // What was paid on the plan, and goods that came back against it, cover the parts in order.
        $plans = DB::table('instalments as i')->join('sales as s', 's.id', '=', 'i.sale_id')->join('customers as c', 'c.id', '=', 'i.customer_id')
            ->where('i.tenant_id', $tenant)->where('s.status', 'posted')
            ->when($customerId, fn ($q) => $q->where('i.customer_id', $customerId))->when($saleId, fn ($q) => $q->where('i.sale_id', $saleId))
            ->groupBy('s.id', 's.number', 's.occurred_at', 's.tenant_id', 'c.id', 'c.name', 'c.phone')
            ->selectRaw('s.id AS sale_id, s.number, s.occurred_at, c.id AS customer_id, c.name AS customer, c.phone, sum(i.amount) AS total, count(*) AS parts')
            ->selectRaw('coalesce(sum(i.amount) FILTER (WHERE i.due_on < ?), 0) AS due_before_today, coalesce(sum(i.amount) FILTER (WHERE i.due_on <= ?), 0) AS due_by_today', [$today, $today])
            ->selectRaw('(SELECT coalesce(sum(p.amount), 0) FROM payments p WHERE p.tenant_id = s.tenant_id AND p.plan_sale_id = s.id)
                + (SELECT coalesce(sum(r.credited), 0) FROM sale_returns r WHERE r.tenant_id = s.tenant_id AND r.sale_id = s.id) AS covered')
            ->selectRaw("(SELECT coalesce(sum(l.debit - l.credit), 0) FROM ledger_entries l WHERE l.tenant_id = s.tenant_id AND l.customer_id = c.id AND l.account = 'receivable') AS balance");

        // Nobody owes more on a plan than they owe in all: general Baki payments may have cleared it.
        $left = 'greatest(least(total - covered, balance), 0)';

        return DB::query()->fromSub($plans, 'plan')->whereRaw("{$left} > 0")
            ->selectRaw("sale_id, number, occurred_at, customer_id, customer, phone, parts, total::numeric(14,2)::text AS total, ({$left})::numeric(14,2)::text AS remaining,
                greatest(due_before_today - (total - {$left}), 0)::numeric(14,2)::text AS overdue, greatest(due_by_today - (total - {$left}), 0)::numeric(14,2)::text AS due_now")
            ->orderByRaw("greatest(due_before_today - (total - {$left}), 0) DESC")->orderByRaw("greatest(due_by_today - (total - {$left}), 0) DESC")->orderBy('occurred_at');
    }

    /** @return list<array{position: int, due_on: string, amount: string, paid: string}> parts of one plan, filled in order */
    public function parts(string $saleId): array
    {
        $parts = Instalment::where('sale_id', $saleId)->orderBy('position')->get();
        $plan = $this->open(saleId: $saleId)->first();
        $covered = Decimal::sum($parts->pluck('amount'))->minus(Decimal::of($plan->remaining ?? 0));

        return $parts->map(function (Instalment $part) use (&$covered) {
            $paid = BigDecimal::min($covered, $part->amount);
            $covered = $covered->minus($paid);

            return ['position' => $part->position, 'due_on' => $part->due_on->toDateString(), 'amount' => $part->amount, 'paid' => (string) Decimal::money($paid)];
        })->all();
    }

    /** Collects Baki against one plan. */
    public function collect(string $saleId, array $data): Payment
    {
        $plan = Instalment::where('sale_id', $saleId)->first() ?? throw new DomainRuleException('plan_not_found', 'This sale has no instalments.', 404);

        return DB::transaction(function () use ($plan, $saleId, $data) {
            $customer = Customer::withTrashed()->whereKey($plan->customer_id)->lockForUpdate()->firstOrFail();
            $known = Payment::where('client_id', $data['client_id'])->exists();
            $remaining = Decimal::of($this->open(saleId: $saleId)->first()->remaining ?? 0);
            if (! $known && Decimal::money($data['amount'])->isGreaterThan($remaining)) {
                throw new DomainRuleException('more_than_due', 'The amount is more than the due.', 409, ['due' => (string) $remaining]);
            }
            $payment = $this->money->collect($customer, $data + ['plan_sale_id' => $saleId]);
            if (! $known) {
                $customer->refresh()->update(['due_date' => $this->nextDate($customer->id)]);
            }

            return $payment;
        });
    }

    /** The day of the customer's next unpaid part, which the reminders use. */
    private function nextDate(string $customerId): ?string
    {
        $dates = [];
        foreach ($this->open($customerId)->pluck('sale_id') as $saleId) {
            foreach ($this->parts($saleId) as $part) {
                if (Decimal::of($part['paid'])->isLessThan($part['amount'])) {
                    $dates[] = $part['due_on'];
                    break;
                }
            }
        }

        return $dates ? min($dates) : null;
    }
}
