<?php

namespace App\Services;

use App\Exceptions\DomainRuleException;
use App\Models\Customer;
use App\Models\Notice;
use App\Models\Reminder;
use App\Models\Sale;
use App\Services\Billing\Entitlements;
use App\Services\Sms\SmsService;
use App\Support\Decimal;
use App\Support\TenantContext;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Looks at the open shop once a day and tells its people what needs attention.
 * It runs from the scheduler, and also when someone opens the notices, so a host without a scheduler still works.
 */
final class DailyNews
{
    private const DAYS_BEFORE_END = 7;

    private const DAYS_BETWEEN_REMINDERS = 7;

    public function __construct(
        private TenantContext $context,
        private Notices $notices,
        private ReportService $reports,
        private Entitlements $plan,
        private Ledger $ledger,
        private SmsService $sms,
    ) {}

    public function gather(): void
    {
        $today = $this->reports->today();
        $yesterday = CarbonImmutable::parse($today)->subDay()->toDateString();
        $tell = fn (string $kind, string $key, array $data, ?string $permission = null) => $this->notices->tell($this->context->tenant()->id, $kind, $key, $data, $permission);

        [$from, $to] = $this->reports->range($yesterday, $yesterday);
        if ($sales = Sale::where('status', 'posted')->where('occurred_at', '>=', $from)->where('occurred_at', '<', $to)->count()) {
            $result = $this->reports->profitAndLoss($yesterday, $yesterday);
            $tell('day_summary', $yesterday, ['date' => $yesterday, 'sales' => $sales, 'net_sales' => $result['net_sales'], 'net_profit' => $result['net_profit']], 'view_reports');
        }
        if ($promised = $this->reports->promisedCount()) {
            $tell('dues_today', $today, ['count' => $promised], 'collect_due');
        }
        $this->onRise('low_stock', $this->reports->lowStockCount(), $today, $tell);
        $this->onRise('expiring', $this->reports->expiringCount(), $today, $tell);

        $plan = $this->plan->current();
        if ($plan['ends_at']) {
            $days = (int) ceil(CarbonImmutable::now()->diffInDays($plan['ends_at'], false));
            $data = ['plan' => $plan['plan']->id, 'status' => $plan['status'], 'ends_at' => $plan['ends_at']->toJSON()];
            $end = $plan['ends_at']->toDateString();
            match (true) {
                $plan['status'] === 'ended' || $plan['status'] === 'grace' => $tell('plan_ended', "{$plan['status']}:{$end}", $data, 'manage_shop'),
                $days <= 1 => $tell('plan_ending', "1:{$end}", $data, 'manage_shop'),
                $days <= 3 => $tell('plan_ending', "3:{$end}", $data, 'manage_shop'),
                $days <= self::DAYS_BEFORE_END => $tell('plan_ending', "7:{$end}", $data, 'manage_shop'),
                default => null,
            };
        }
    }

    /**
     * Sends the shop's own reminder to customers whose promised day is today. Only when the owner switched it on.
     *
     * @return int how many the provider accepted
     */
    public function remindCustomers(): int
    {
        $tenant = $this->context->tenant();
        if (! $tenant->auto_reminders || ! $this->sms->isConnected() || ! $this->plan->has('auto_reminders')) {
            return 0;
        }
        $sent = 0;
        $customers = Customer::where('due_date', $this->reports->today())->whereNotNull('phone')
            ->where(fn ($q) => $q->whereNull('last_reminded_at')->orWhere('last_reminded_at', '<', now()->subDays(self::DAYS_BETWEEN_REMINDERS)))->get();
        foreach ($customers as $customer) {
            if (! $this->ledger->customerBalance($customer->id)->isPositive()) {
                continue;
            }
            try {
                $sent += (int) ($this->remind($customer)['status'] === 'sent');
            } catch (DomainRuleException $problem) {
                if ($problem->errorCode !== 'plan_limit') {
                    throw $problem;
                }
                // The month's messages are used up. The owner is told once.
                $this->notices->tell($tenant->id, 'sms_used_up', substr($this->reports->today(), 0, 7), [], 'manage_shop');
                break;
            }
        }

        return $sent;
    }

    /** @return array{status: string, balance: string} */
    public function remind(Customer $customer): array
    {
        $balance = $this->ledger->customerBalance($customer->id);
        if (blank($customer->phone) || ! $balance->isPositive()) {
            throw new DomainRuleException('nothing_to_remind', 'There is no due or no phone number.', 422);
        }
        $message = $this->sms->toCustomer($customer, self::text($this->context->tenant()->name, (string) $balance));
        if ($message->status === 'failed') {
            return ['status' => 'failed', 'balance' => (string) $balance];
        }
        DB::transaction(function () use ($customer, $balance) {
            Reminder::create(['customer_id' => $customer->id, 'user_id' => auth()->id() ?? $this->context->tenant()->owner_id, 'channel' => 'sms_sent', 'balance' => (string) $balance]);
            $customer->update(['last_reminded_at' => now()]);
        });

        return ['status' => $message->status, 'balance' => (string) $balance];
    }

    /** Kept to one Bangla message where the shop's name allows it. */
    public static function text(string $shop, string $balance): string
    {
        $taka = preg_replace('/\.00$/', '', (string) Decimal::money($balance));
        $bangla = strtr($taka, array_combine(range('0', '9'), ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯']));

        return "{$shop}-এ আপনার বাকি {$bangla} টাকা। সুবিধামতো পরিশোধ করুন।";
    }

    /** Stock news repeats only when it got worse, or after a week. */
    private function onRise(string $kind, int $count, string $today, callable $tell): void
    {
        if ($count === 0) {
            return;
        }
        $last = Notice::where('tenant_id', $this->context->tenant()->id)->where('kind', $kind)->latest('created_at')->first();
        if (! $last || $last->data['count'] < $count || $last->created_at < now()->subDays(7)) {
            $tell($kind, $today, ['count' => $count]);
        }
    }
}
