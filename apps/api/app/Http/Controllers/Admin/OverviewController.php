<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Plan;
use App\Models\PlatformEvent;
use App\Models\PlatformSetting;
use App\Models\SmsMessage;
use App\Models\Subscription;
use App\Models\SubscriptionInvoice;
use App\Models\SubscriptionPayment;
use App\Models\SupportTicket;
use App\Models\Tenant;
use App\Services\Billing\BillingService;
use App\Services\Sms\SmsService;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

class OverviewController extends Controller
{
    private const ZONE = 'Asia/Dhaka';

    public function show()
    {
        $month = CarbonImmutable::now(self::ZONE)->startOfMonth();
        $paying = Subscription::where('paid_until', '>', now());

        return $this->data([
            'shops' => Tenant::query()->open()->count(),
            'new_this_month' => Tenant::whereNull('first_id')->where('created_at', '>=', $month->utc())->count(),
            'used_this_week' => Tenant::query()->open()->where('last_used_on', '>=', CarbonImmutable::now(self::ZONE)->subDays(6)->toDateString())->count(),
            'on_trial' => Subscription::where('trial_ends_at', '>', now())->where(fn ($q) => $q->whereNull('paid_until')->orWhere('paid_until', '<=', now()))->count(),
            'paying' => (clone $paying)->where('monthly_price', '>', 0)->count(),
            // What the running plans bring in a month, at the price each shop paid. Days we gave count as nothing.
            'monthly_value' => (string) (clone $paying)->selectRaw('coalesce(sum(monthly_price), 0)::numeric(12,2)::text AS total')->value('total'),
            'by_plan' => Plan::orderBy('position')->get()->map(fn (Plan $plan) => $plan->only('id', 'name_bn', 'name_en') + ['shops' => (clone $paying)->where('plan_id', $plan->id)->count()])
                ->reject(fn ($plan) => $plan['id'] === Plan::FREE)->values(),
            'received' => SubscriptionInvoice::where('status', 'paid')->where('paid_at', '>=', $month->subMonths(11)->utc())
                ->selectRaw("to_char(paid_at AT TIME ZONE ?, 'YYYY-MM') AS month, sum(amount)::text AS amount, count(*) AS bills", [self::ZONE])
                ->groupBy('month')->orderBy('month')->toBase()->get(),
            'payments_waiting' => SubscriptionPayment::where('status', 'waiting')->count(),
            'tickets_open' => SupportTicket::where('status', 'open')->count(),
            'sms_this_month' => (int) SmsMessage::where('created_at', '>=', $month->utc())->where('status', '<>', 'failed')->sum('parts'),
        ]);
    }

    /** Each line is measured now. Nothing here is assumed to be fine. */
    public function health(BillingService $billing, SmsService $sms)
    {
        $daily = PlatformSetting::read('daily_run_at');
        $free = @disk_free_space(storage_path());
        $lastSms = SmsMessage::where('created_at', '>=', now()->subDay())->selectRaw("count(*) AS total, sum(CASE WHEN status = 'sent' THEN 0 ELSE 1 END) AS failed")->toBase()->first();

        return $this->data([
            'environment' => app()->environment(),
            'php' => PHP_VERSION,
            'database' => DB::selectOne("SELECT current_setting('server_version') AS version, pg_database_size(current_database()) AS size"),
            'disk_free' => $free === false ? null : (int) $free,
            'daily_run_at' => $daily,
            'daily_run_ok' => $daily !== null && CarbonImmutable::parse($daily)->isAfter(now()->subHours(26)),
            'sms' => ['connected' => $sms->isConnected(), 'driver' => config('dokanos.sms.driver'), 'last_day' => (int) $lastSms->total, 'failed' => (int) $lastSms->failed],
            'gateways' => array_keys($billing->openGateways()),
            'codes' => config('dokanos.otp_driver'),
        ]);
    }

    public function events()
    {
        return $this->page(
            PlatformEvent::with(['admin:id,name', 'tenant:id,name'])->latest('created_at')->orderByDesc('id')->paginate(50),
            fn (PlatformEvent $e) => $e->only('id', 'action', 'data', 'created_at') + ['admin' => $e->admin?->name, 'shop' => $e->tenant?->only('id', 'name')],
        );
    }
}
