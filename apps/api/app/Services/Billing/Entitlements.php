<?php

namespace App\Services\Billing;

use App\Exceptions\DomainRuleException;
use App\Models\AssistantQuestion;
use App\Models\Branch;
use App\Models\Membership;
use App\Models\Plan;
use App\Models\Product;
use App\Models\SmsMessage;
use App\Models\Subscription;
use App\Support\TenantContext;
use Carbon\CarbonImmutable;

/**
 * What a shop's plan allows now. The answer comes from stored dates, so it is right even if no scheduled job ran.
 *
 * A plan that ends never locks a shop out of selling or of its own records. It only stops the shop from adding
 * more than the free plan allows, and stops messages that cost money.
 */
final class Entitlements
{
    public const FEATURES = ['auto_reminders'];

    public function __construct(private TenantContext $context) {}

    /** @return array{plan: Plan, status: string, ends_at: ?CarbonImmutable} status is trial, active, grace, ended or free */
    public function of(string $tenantId): array
    {
        $subscription = Subscription::find($tenantId);
        $now = CarbonImmutable::now();
        $paid = $subscription?->paid_until?->toImmutable();
        $trial = $subscription?->trial_ends_at?->toImmutable();

        [$planId, $status, $ends] = match (true) {
            $paid && $paid > $now => [$subscription->plan_id, 'active', $paid],
            $trial && $trial > $now => [config('dokanos.billing.trial_plan'), 'trial', $trial],
            $paid && $paid->addDays(config('dokanos.billing.grace_days')) > $now => [$subscription->plan_id, 'grace', $paid],
            default => [Plan::FREE, $paid || $trial ? 'ended' : 'free', $paid ?? $trial],
        };

        return ['plan' => Plan::findOrFail($planId), 'status' => $status, 'ends_at' => $ends];
    }

    public function current(): array
    {
        return $this->of($this->context->tenant()->id);
    }

    public function has(string $feature): bool
    {
        return in_array($feature, $this->current()['plan']->features, true);
    }

    /** @return array{products: int, staff: int, sms: int, branches: int, questions: int} */
    public function usage(): array
    {
        return ['products' => $this->products(), 'staff' => $this->staff(), 'sms' => $this->smsThisMonth(), 'branches' => $this->branches(), 'questions' => $this->questionsThisMonth()];
    }

    public function assertRoomForProduct(): void
    {
        $limit = $this->current()['plan']->max_products;
        if ($limit !== null && $this->products() >= $limit) {
            $this->refuse('products', $limit);
        }
    }

    public function assertRoomForStaff(): void
    {
        $limit = $this->current()['plan']->max_staff;
        if ($limit !== null && $this->staff() >= $limit) {
            $this->refuse('staff', $limit);
        }
    }

    public function assertRoomForSms(int $parts): void
    {
        $limit = $this->current()['plan']->monthly_sms;
        if ($this->smsThisMonth() + $parts > $limit) {
            $this->refuse('sms', $limit);
        }
    }

    public function assertRoomForBranch(): void
    {
        $limit = $this->current()['plan']->max_branches;
        if ($limit !== null && $this->branches() >= $limit) {
            $this->refuse('branches', $limit);
        }
    }

    public function assertRoomForQuestion(): void
    {
        $limit = $this->current()['plan']->monthly_questions;
        if ($this->questionsThisMonth() >= $limit) {
            $this->refuse('questions', $limit);
        }
    }

    private function branches(): int
    {
        return Branch::where('is_active', true)->count();
    }

    /** Questions that got an answer, or may still get one. */
    private function questionsThisMonth(): int
    {
        $tenant = $this->context->tenant();
        $month = CarbonImmutable::now($tenant->timezone)->startOfMonth()->utc();

        // Starting again does not give the month's questions back.
        return array_sum(array_map(fn (string $books) => TenantContext::within($books, fn () => AssistantQuestion::withoutGlobalScopes()->where('tenant_id', $books)
            ->where(fn ($q) => $q->where('status', 'answered')->orWhere(fn ($q) => $q->where('status', 'asking')->where('created_at', '>', now()->subMinutes(10))))
            ->where('created_at', '>=', $month)->count()), $tenant->allBooks()));
    }

    private function products(): int
    {
        return Product::where('is_active', true)->count();
    }

    /** Everyone who can enter, apart from the owner. */
    private function staff(): int
    {
        return Membership::where('tenant_id', $this->context->tenant()->id)->where('is_active', true)->where('role', '<>', 'owner')->count();
    }

    /** Message parts the provider charged for. One without an answer may have been sent, so it counts. */
    private function smsThisMonth(): int
    {
        $tenant = $this->context->tenant();

        return TenantContext::asPlatform(fn () => (int) SmsMessage::whereIn('tenant_id', $tenant->allBooks())->where('status', '<>', 'failed')
            ->where('created_at', '>=', CarbonImmutable::now($tenant->timezone)->startOfMonth()->utc())->sum('parts'));
    }

    private function refuse(string $what, int $limit): never
    {
        throw new DomainRuleException('plan_limit', "Your plan allows {$limit} {$what}.", 402, ['what' => $what, 'limit' => $limit]);
    }
}
