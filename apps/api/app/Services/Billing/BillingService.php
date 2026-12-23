<?php

namespace App\Services\Billing;

use App\Exceptions\DomainRuleException;
use App\Models\Plan;
use App\Models\Subscription;
use App\Models\SubscriptionInvoice;
use App\Models\SubscriptionPayment;
use App\Services\Notices;
use App\Support\Decimal;
use App\Support\TenantContext;
use Brick\Math\RoundingMode;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** Sells plan time. Time is added in one place, once per invoice, and only after the money was confirmed. */
final class BillingService
{
    /** @var array<string, PaymentGateway> */
    private array $gateways;

    public function __construct(ManualTransfer $transfer, SslCommerz $sslcommerz, private Notices $notices)
    {
        $this->gateways = [$sslcommerz->key() => $sslcommerz, $transfer->key() => $transfer];
    }

    /** @return array<string, PaymentGateway> */
    public function openGateways(): array
    {
        return array_filter($this->gateways, fn (PaymentGateway $gateway) => $gateway->isReady());
    }

    /**
     * What the shop would pay and get. Unused paid time of another plan is not lost: its value buys time on the new one.
     *
     * @return array{plan: Plan, months: int, amount: string, from: CarbonImmutable, until: CarbonImmutable, carried_days: int}
     */
    public function quote(string $tenantId, Plan $plan, int $months): array
    {
        if (! Decimal::of($plan->monthly_price)->isPositive()) {
            throw new DomainRuleException('plan_not_for_sale', 'The free plan needs no payment.');
        }
        $period = $this->period(Subscription::find($tenantId), $plan, $months, $plan->monthly_price);

        return ['plan' => $plan, 'months' => $months, 'amount' => (string) Decimal::money($plan->monthly_price)->multipliedBy($months)] + $period;
    }

    /** @return array{payment: SubscriptionPayment, redirect: ?string} */
    public function pay(string $tenantId, string $userId, Plan $plan, int $months, string $gatewayKey, array $input): array
    {
        $gateway = $this->openGateways()[$gatewayKey] ?? throw new DomainRuleException('gateway_not_ready', 'This way of paying is not open.', 409);
        $quote = $this->quote($tenantId, $plan, $months);

        $payment = DB::transaction(function () use ($tenantId, $userId, $plan, $months, $quote, $gatewayKey) {
            // Bills nobody paid are closed, so the shop has one open bill at most. One with money on the way stays.
            SubscriptionInvoice::where('tenant_id', $tenantId)->where('status', 'open')
                ->whereDoesntHave('payments', fn ($q) => $q->whereIn('status', ['waiting', 'started', 'paid']))->update(['status' => 'void']);
            $invoice = SubscriptionInvoice::create([
                'tenant_id' => $tenantId, 'user_id' => $userId, 'plan_id' => $plan->id, 'months' => $months, 'status' => 'open',
                'number' => sprintf('DOS-%06d', DB::selectOne("SELECT nextval('subscription_invoice_number') AS n")->n),
                'monthly_price' => $plan->monthly_price, 'amount' => $quote['amount'],
            ]);

            return SubscriptionPayment::create([
                'tenant_id' => $tenantId, 'invoice_id' => $invoice->id, 'gateway' => $gatewayKey, 'status' => 'started',
                'reference' => 'DOS'.strtoupper(Str::random(20)), 'amount' => $invoice->amount,
            ]);
        });

        try {
            $redirect = $gateway->start($payment, $input);
        } catch (\Throwable $problem) {
            $payment->update(['status' => 'failed']);
            $payment->invoice->update(['status' => 'void']);
            throw $problem;
        }

        return ['payment' => $payment, 'redirect' => $redirect];
    }

    /** Asks the gateway and records what it says. Safe to repeat. */
    public function refresh(SubscriptionPayment $payment, array $hint = []): SubscriptionPayment
    {
        if (! in_array($payment->status, ['started', 'failed'], true)) {
            return $payment;
        }
        $answer = $this->gateways[$payment->gateway]->check($payment, $hint);
        if ($answer->status === 'started') {
            return $payment;
        }

        return TenantContext::asPlatform(function () use ($payment, $answer) {
            try {
                return DB::transaction(function () use ($payment, $answer) {
                    $payment = SubscriptionPayment::whereKey($payment->id)->lockForUpdate()->firstOrFail();
                    if (! in_array($payment->status, ['started', 'failed'], true)) {
                        return $payment;
                    }
                    $payment->fill(['details' => $answer->details, 'transaction_id' => $answer->transactionId]);
                    if ($answer->status === 'paid') {
                        return $this->confirm($payment);
                    }
                    $payment->fill(['status' => $answer->status])->save();

                    return $payment;
                });
            } catch (UniqueConstraintViolationException) {
                throw new DomainRuleException('transaction_used', 'This transaction was already used.', 409);
            }
        });
    }

    /** A person at the platform saw the money, or did not find it. */
    public function review(string $paymentId, bool $received, string $adminId, ?string $note): SubscriptionPayment
    {
        return TenantContext::asPlatform(fn () => DB::transaction(function () use ($paymentId, $received, $adminId, $note) {
            $payment = SubscriptionPayment::whereKey($paymentId)->lockForUpdate()->firstOrFail();
            if ($payment->status !== 'waiting') {
                throw new DomainRuleException('already_reviewed', 'This payment was already decided.', 409);
            }
            $payment->fill(['reviewed_by' => $adminId, 'reviewed_at' => now(), 'note' => $note]);
            if ($received) {
                return $this->confirm($payment);
            }
            $payment->fill(['status' => 'refused'])->save();
            $payment->invoice->update(['status' => 'void']);
            $this->notices->tell($payment->tenant_id, 'payment_refused', $payment->id, ['number' => $payment->invoice->number, 'note' => $note], 'manage_shop');

            return $payment;
        }));
    }

    /** Free days from the platform, for a problem we caused or a promise we made. */
    public function grant(string $tenantId, Plan $plan, int $days): Subscription
    {
        return TenantContext::asPlatform(fn () => DB::transaction(function () use ($tenantId, $plan, $days) {
            $subscription = $this->locked($tenantId);
            $running = $subscription->paid_until?->isFuture() ?? false;
            if ($running && $subscription->plan_id !== $plan->id) {
                throw new DomainRuleException('other_plan_running', 'The shop has paid for another plan. Give days on that plan.', 409);
            }
            $start = $running ? $subscription->paid_until : $subscription->trial_ends_at;
            $from = $start?->isFuture() ? $start->toImmutable() : CarbonImmutable::now();
            // A gift has no price, but time that was paid for keeps its value.
            $subscription->update([
                'plan_id' => $plan->id, 'paid_until' => $from->addDays($days), 'monthly_price' => $running ? $subscription->monthly_price : 0,
            ]);
            $this->notices->tell($tenantId, 'days_given', (string) Str::uuid(), ['days' => $days], 'manage_shop');

            return $subscription;
        }));
    }

    private function confirm(SubscriptionPayment $payment): SubscriptionPayment
    {
        $invoice = SubscriptionInvoice::with('plan')->whereKey($payment->invoice_id)->lockForUpdate()->firstOrFail();
        $payment->fill(['status' => 'paid'])->save();
        if ($invoice->status === 'paid') {
            // Two payments for one bill. The second is kept for a person to return, and adds no time.
            $payment->update(['details' => ($payment->details ?? []) + ['problem' => 'paid_twice']]);

            return $payment;
        }
        $subscription = $this->locked($invoice->tenant_id);
        $period = $this->period($subscription, $invoice->plan, $invoice->months, $invoice->monthly_price);
        $subscription->update(['plan_id' => $invoice->plan_id, 'monthly_price' => $invoice->monthly_price, 'paid_until' => $period['until']]);
        $invoice->update(['status' => 'paid', 'paid_at' => now(), 'period_from' => $period['from'], 'period_until' => $period['until']]);
        $this->notices->tell($invoice->tenant_id, 'payment_received', $invoice->id, ['number' => $invoice->number, 'amount' => $invoice->amount, 'until' => $period['until']->toJSON()], 'manage_shop');

        return $payment;
    }

    /** @return array{from: CarbonImmutable, until: CarbonImmutable, carried_days: int} */
    private function period(?Subscription $subscription, Plan $plan, int $months, string $price): array
    {
        $now = CarbonImmutable::now();
        $paid = $subscription?->paid_until?->toImmutable();
        $trial = $subscription?->trial_ends_at?->toImmutable();
        if ($subscription && $paid > $now && $subscription->plan_id !== $plan->id) {
            $left = (int) $now->diffInSeconds($paid);
            $carried = Decimal::of($left)->multipliedBy($subscription->monthly_price)->dividedBy($price, 0, RoundingMode::Up)->toInt();

            return ['from' => $now, 'until' => $now->addMonthsNoOverflow($months)->addSeconds($carried), 'carried_days' => intdiv($carried + 43200, 86400)];
        }
        // A renewal in the grace days goes on from the old end. Days left of a trial are kept.
        $grace = config('dokanos.billing.grace_days');
        $from = $paid && $paid->addDays($grace) > $now ? $paid : ($trial && $trial > $now ? $trial : $now);

        return ['from' => $from, 'until' => $from->addMonthsNoOverflow($months), 'carried_days' => 0];
    }

    private function locked(string $tenantId): Subscription
    {
        Subscription::createOrFirst(['tenant_id' => $tenantId]);

        return Subscription::whereKey($tenantId)->lockForUpdate()->firstOrFail();
    }
}
