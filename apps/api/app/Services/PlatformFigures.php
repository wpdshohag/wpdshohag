<?php

namespace App\Services;

use App\Models\Plan;
use App\Models\SmsMessage;
use App\Models\Subscription;
use App\Models\SubscriptionInvoice;
use App\Models\SubscriptionPayment;
use App\Models\SupportTicket;
use App\Models\Tenant;
use App\Support\Decimal;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

/** How the platform itself is doing: its customers, its income and who needs a call. Never what a shop sells. */
final class PlatformFigures
{
    private const ZONE = 'Asia/Dhaka';

    /** A trial or a paid plan is talked about this many days before it ends. */
    private const TRIAL_NOTICE = 3;

    private const PLAN_NOTICE = 7;

    /** A shop unused for a week is worth a call. After a month it has left. */
    private const QUIET_FROM = 7;

    private const QUIET_UNTIL = 30;

    private const TRIALS_LOOKED_AT = 90;

    /** What waits for a person, for the numbers beside the menu. */
    public function waiting(): array
    {
        return ['payments' => SubscriptionPayment::where('status', 'waiting')->count(), 'tickets' => SupportTicket::where('status', 'open')->count()];
    }

    public function overview(int $days): array
    {
        $waiting = SubscriptionPayment::where('status', 'waiting')->selectRaw('count(*) AS count, coalesce(sum(amount), 0)::numeric(12,2)::text AS amount')->toBase()->first();

        return [
            'work' => [
                'payments' => $waiting->count, 'payments_amount' => $waiting->amount, 'payments_since' => SubscriptionPayment::where('status', 'waiting')->oldest()->first()?->created_at,
                'tickets' => SupportTicket::where('status', 'open')->count(), 'tickets_since' => SupportTicket::where('status', 'open')->oldest('last_message_at')->first()?->last_message_at,
            ],
            'shops' => Tenant::query()->open()->count(),
            'used_today' => $this->usedSince(0),
            'used_this_week' => $this->usedSince(6),
            'sms_this_month' => (int) SmsMessage::where('created_at', '>=', $this->today()->startOfMonth()->utc())->where('status', '<>', 'failed')->sum('parts'),
            'standing' => $this->standing(),
            'types' => Tenant::query()->open()->selectRaw('business_type AS type, count(*) AS shops')->groupBy('business_type')->orderByDesc('shops')->orderBy('type')->toBase()->get(),
            'trials' => $this->trials(),
            'income' => $this->income(),
            'growth' => $this->growth($days),
        ];
    }

    /**
     * Open shops that need a talk, the most urgent first. Each row carries its one reason in "care" and the date
     * behind it in "care_date".
     */
    public function needCare(): Builder
    {
        $now = CarbonImmutable::now();
        $today = $this->today();
        $shops = Tenant::query()->open()->whereNull('tenants.blocked_at')->leftJoin('subscriptions AS p', 'p.tenant_id', '=', 'tenants.id')
            ->selectRaw(<<<'SQL'
                tenants.id AS care_id, p.paid_until, p.trial_ends_at, tenants.last_used_on AS used_on,
                CASE
                    WHEN p.paid_until <= ? AND p.paid_until > ? THEN 1
                    WHEN p.paid_until > ? AND p.paid_until <= ? THEN 2
                    WHEN p.trial_ends_at > ? AND p.trial_ends_at <= ? AND (p.paid_until IS NULL OR p.paid_until <= ?) THEN 3
                    WHEN tenants.last_used_on <= ? AND tenants.last_used_on >= ? THEN 4
                END AS care_rank
            SQL, [
                $now, $now->subDays(config('dokanos.billing.grace_days')), $now, $now->addDays(self::PLAN_NOTICE), $now, $now->addDays(self::TRIAL_NOTICE), $now,
                $today->subDays(self::QUIET_FROM)->toDateString(), $today->subDays(self::QUIET_UNTIL)->toDateString(),
            ]);

        return Tenant::query()->joinSub($shops, 'care', 'care.care_id', '=', 'tenants.id')->whereNotNull('care_rank')->select('tenants.*')
            ->selectRaw("(ARRAY['grace', 'plan_ending', 'trial_ending', 'quiet'])[care_rank] AS care")
            ->selectRaw("CASE care_rank WHEN 3 THEN to_char(care.trial_ends_at AT TIME ZONE ?, 'YYYY-MM-DD') WHEN 4 THEN care.used_on::text ELSE to_char(care.paid_until AT TIME ZONE ?, 'YYYY-MM-DD') END AS care_date", [self::ZONE, self::ZONE])
            ->orderBy('care_rank')->orderBy('care_date')->orderBy('tenants.id');
    }

    /** @return list<string> the days of the last month on which this shop was used, whichever books were open */
    public function daysUsed(Tenant $tenant): array
    {
        return DB::table('shop_days')->whereIn('tenant_id', $tenant->allBooks())->where('day', '>', $this->today()->subDays(30)->toDateString())->distinct()->orderBy('day')->pluck('day')->all();
    }

    /** The first day that was counted, so an empty past is not taken for shops that stayed away. */
    public function countedSince(): ?string
    {
        return DB::table('shop_days')->min('day');
    }

    /** Every open shop is in exactly one of these. */
    private function standing(): object
    {
        $now = CarbonImmutable::now();

        return Tenant::query()->open()->leftJoin('subscriptions AS s', 's.tenant_id', '=', 'tenants.id')->selectRaw(<<<'SQL'
            count(*) FILTER (WHERE s.paid_until > ? AND s.monthly_price > 0) AS paying,
            count(*) FILTER (WHERE s.paid_until > ? AND s.monthly_price = 0) AS gifted,
            count(*) FILTER (WHERE s.trial_ends_at > ? AND (s.paid_until IS NULL OR s.paid_until <= ?)) AS trial,
            count(*) FILTER (WHERE s.paid_until <= ? AND s.paid_until > ? AND (s.trial_ends_at IS NULL OR s.trial_ends_at <= ?)) AS grace,
            count(*) FILTER (WHERE (s.paid_until IS NULL OR s.paid_until <= ?) AND (s.trial_ends_at IS NULL OR s.trial_ends_at <= ?)) AS free,
            count(*) FILTER (WHERE tenants.blocked_at IS NOT NULL) AS blocked
        SQL, [$now, $now, $now, $now, $now, $grace = $now->subDays(config('dokanos.billing.grace_days')), $now, $grace, $now])->toBase()->first();
    }

    /** Of the trials that ended lately, how many shops have ever paid. */
    private function trials(): array
    {
        $now = CarbonImmutable::now();
        $ended = Subscription::whereBetween('trial_ends_at', [$now->subDays(self::TRIALS_LOOKED_AT), $now]);

        return [
            'days' => self::TRIALS_LOOKED_AT, 'ended' => (clone $ended)->count(),
            'bought' => $ended->whereIn('tenant_id', SubscriptionInvoice::where('status', 'paid')->select('tenant_id'))->count(),
        ];
    }

    private function income(): array
    {
        $now = CarbonImmutable::now(self::ZONE);
        $month = $now->startOfMonth();
        $paid = SubscriptionInvoice::where('status', 'paid');
        $between = fn (CarbonImmutable $from, CarbonImmutable $to) => (string) Decimal::money((clone $paid)->where('paid_at', '>=', $from->utc())->where('paid_at', '<=', $to->utc())->selectRaw('coalesce(sum(amount), 0)::text AS total')->value('total'));
        $rows = (clone $paid)->where('paid_at', '>=', $month->subMonths(11)->utc())
            ->selectRaw("to_char(paid_at AT TIME ZONE ?, 'YYYY-MM') AS month, sum(amount)::text AS amount, count(*) AS bills", [self::ZONE])
            ->groupBy('month')->toBase()->get()->keyBy('month');
        // What running plans bring in a month, at the price each shop paid. Days we gave count as nothing.
        $plans = Subscription::where('paid_until', '>', now())->where('monthly_price', '>', 0)
            ->selectRaw('plan_id, count(*) AS shops, sum(monthly_price)::numeric(12,2)::text AS value')->groupBy('plan_id')->toBase()->get()->keyBy('plan_id');

        return [
            'this_month' => $between($month, $now),
            // The same number of days into last month, so a month that has just begun is not compared with a whole one.
            'last_month_so_far' => $between($month->subMonth(), $now->subMonthNoOverflow()),
            'monthly_value' => (string) $plans->reduce(fn ($sum, $row) => $sum->plus($row->value), Decimal::money('0')),
            'months' => collect(range(11, 0))->map(fn (int $back) => $month->subMonths($back)->format('Y-m'))
                ->map(fn (string $key) => ['month' => $key, 'amount' => $rows[$key]->amount ?? '0.00', 'bills' => $rows[$key]->bills ?? 0])->all(),
            'plans' => Plan::where('id', '<>', Plan::FREE)->orderBy('position')->get()
                ->map(fn (Plan $plan) => $plan->only('id', 'name_bn', 'name_en', 'monthly_price') + ['shops' => $plans[$plan->id]->shops ?? 0, 'value' => $plans[$plan->id]->value ?? '0.00'])->all(),
        ];
    }

    /** New shops and shops in use, for each day. A shop that opened new books is still the same shop. */
    private function growth(int $days): array
    {
        $today = $this->today();
        $from = $today->subDays($days - 1);
        $new = fn () => Tenant::query()->kept()->whereNull('first_id');
        $opened = $new()->where('created_at', '>=', $from->utc())->selectRaw('(created_at AT TIME ZONE ?)::date::text AS day, count(*) AS shops', [self::ZONE])->groupBy('day')->toBase()->pluck('shops', 'day');
        $since = $this->countedSince();
        $used = DB::table('shop_days AS d')->join('tenants AS t', 't.id', '=', 'd.tenant_id')->where('d.day', '>=', $from->toDateString())
            ->selectRaw('d.day::text AS day, count(DISTINCT coalesce(t.first_id, t.id)) AS shops')->groupBy('d.day')->pluck('shops', 'day');

        return [
            'days' => $days, 'new' => (int) $opened->sum(),
            'new_before' => $new()->where('created_at', '>=', $from->subDays($days)->utc())->where('created_at', '<', $from->utc())->count(),
            'counted_since' => $since,
            'daily' => collect(range(0, $days - 1))->map(fn (int $i) => $from->addDays($i)->toDateString())
                ->map(fn (string $day) => ['date' => $day, 'new' => $opened[$day] ?? 0, 'used' => $since !== null && $day >= $since ? ($used[$day] ?? 0) : null])->all(),
        ];
    }

    private function usedSince(int $daysAgo): int
    {
        return Tenant::query()->open()->where('last_used_on', '>=', $this->today()->subDays($daysAgo)->toDateString())->count();
    }

    private function today(): CarbonImmutable
    {
        return CarbonImmutable::now(self::ZONE)->startOfDay();
    }
}
