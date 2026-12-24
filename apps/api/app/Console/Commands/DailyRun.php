<?php

namespace App\Console\Commands;

use App\Enums\Role;
use App\Models\PlatformSetting;
use App\Models\SubscriptionPayment;
use App\Models\Tenant;
use App\Services\AccountEraser;
use App\Services\Billing\BillingService;
use App\Services\DailyNews;
use App\Support\TenantContext;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

/** The morning round: news for every shop, reminders for those who want them, and payments that never reported back. */
class DailyRun extends Command
{
    protected $signature = 'dokanos:daily';

    protected $description = 'Gathers notices, sends automatic reminders, rechecks open payments and deletes accounts whose time is up';

    public function handle(TenantContext $context, DailyNews $news, BillingService $billing, AccountEraser $accounts): int
    {
        $shops = $sent = $failed = 0;
        foreach (Tenant::query()->open()->whereNull('blocked_at')->where('last_used_on', '>=', now()->subDays(30)->toDateString())->orderBy('id')->lazyById(200) as $tenant) {
            // One shop with a problem must not keep the news from the others.
            try {
                $context->enter($tenant, Role::Owner);
                $news->gather();
                $sent += $news->remindCustomers();
                $shops++;
            } catch (\Throwable $problem) {
                $failed++;
                Log::error('Daily run failed for a shop', ['shop' => $tenant->id, 'problem' => $problem->getMessage()]);
            } finally {
                $context->leave();
            }
        }

        $open = TenantContext::asPlatform(fn () => SubscriptionPayment::where('status', 'started')->where('gateway', 'sslcommerz')
            ->whereBetween('created_at', [now()->subDays(3), now()->subMinutes(30)])->get());
        foreach ($open as $payment) {
            rescue(fn () => $billing->refresh($payment));
        }

        $gone = $accounts->eraseDue();

        PlatformSetting::write('daily_run_at', now()->toJSON());
        $this->info("Shops: {$shops}, problems: {$failed}, reminders sent: {$sent}, payments checked: {$open->count()}, accounts deleted: {$gone['erased']}, not yet: {$gone['failed']}");

        return $failed ? self::FAILURE : self::SUCCESS;
    }
}
