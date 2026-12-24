<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Plan;
use App\Models\PlatformSetting;
use App\Models\SubscriptionInvoice;
use App\Models\SubscriptionPayment;
use App\Services\Audit;
use App\Services\Billing\BillingService;
use App\Services\Billing\Entitlements;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\Rule;

class BillingController extends Controller
{
    public function __construct(private BillingService $billing, private Entitlements $plan, private TenantContext $context) {}

    /** What the public front page shows. No one is signed in here, so it holds nothing about any shop. */
    public function offers()
    {
        return $this->data([
            'plans' => $this->plans(),
            'trial_days' => config('dokanos.billing.trial_days'),
            'support_phone' => PlatformSetting::read('support_phone'),
            'support_email' => PlatformSetting::read('support_email'),
            'assistant' => (bool) config('dokanos.assistant.key'),
        ]);
    }

    public function show()
    {
        $current = $this->plan->current();

        return $this->data([
            'current' => ['plan' => $current['plan']->id, 'status' => $current['status'], 'ends_at' => $current['ends_at']],
            'usage' => $this->plan->usage(),
            'plans' => $this->plans(),
            'months' => config('dokanos.billing.months'),
            // Questions are part of a plan only where the assistant can answer them.
            'assistant' => (bool) config('dokanos.assistant.key'),
            'gateways' => (object) array_map(fn ($gateway) => $gateway->describe(), $this->billing->openGateways()),
            'invoices' => $this->invoices()->with(['payments' => fn ($q) => $q->latest()])->latest()->limit(24)->get()->map($this->invoice(...)),
        ]);
    }

    public function quote(Request $request)
    {
        $data = $request->validate($this->choice());
        $quote = $this->billing->quote($this->context->tenant()->id, Plan::findOrFail($data['plan']), (int) $data['months']);

        return $this->data(['plan' => $quote['plan']->id] + array_diff_key($quote, ['plan' => 0]));
    }

    public function pay(Request $request, Audit $audit)
    {
        $this->normalizePhone($request, 'sender');
        $data = $request->validate($this->choice() + [
            'gateway' => ['required', 'string', 'max:20'],
            'channel' => ['nullable', 'required_if:gateway,transfer', 'in:bkash,nagad'],
            'sender' => ['nullable', 'required_if:gateway,transfer', self::phoneRule()],
            'transaction_id' => ['nullable', 'required_if:gateway,transfer', 'string', 'regex:/^\s*[A-Za-z0-9]{6,20}\s*$/'],
        ]);
        $user = $request->user();
        $result = $this->billing->pay($this->context->tenant()->id, $user->id, Plan::findOrFail($data['plan']), (int) $data['months'], $data['gateway'], $data + $user->only('name', 'phone'));
        $audit->record('billing.payment_started', $result['payment'], ['amount' => $result['payment']->amount, 'gateway' => $data['gateway']]);

        return $this->data(['payment' => $this->payment($result['payment']), 'redirect' => $result['redirect']], 201);
    }

    /** The shop came back from the payment page, or wants to know if the money arrived. */
    public function check(string $payment)
    {
        $payment = SubscriptionPayment::where('tenant_id', $this->context->tenant()->id)->whereKey($payment)->firstOrFail();

        return $this->data($this->payment($this->billing->refresh($payment)));
    }

    /**
     * The gateway sends the shopkeeper's browser here, and also calls "ipn" itself. No one is signed in on this path,
     * so nothing in the request is believed: the gateway's server is asked about our own reference.
     */
    public function callback(Request $request, string $result)
    {
        $reference = $request->input('tran_id');
        $payment = is_string($reference)
            ? TenantContext::asPlatform(fn () => SubscriptionPayment::where('gateway', 'sslcommerz')->where('reference', $reference)->first())
            : null;
        if ($payment) {
            try {
                $payment = $this->billing->refresh($payment, ['val_id' => is_string($request->input('val_id')) ? $request->input('val_id') : null]);
            } catch (\Throwable $problem) {
                Log::warning('Payment notice could not be checked', ['payment' => $payment->id, 'kind' => class_basename($problem)]);
                if ($result === 'ipn') {
                    // The gateway tries again when it does not get a success answer.
                    return response()->json(['code' => 'try_again'], 503);
                }
            }
        }
        if ($result === 'ipn') {
            return response()->json(['data' => ['received' => $payment !== null]]);
        }

        return redirect()->away(url('/plan').($payment ? "?payment={$payment->id}" : ''), 303);
    }

    private function choice(): array
    {
        return ['plan' => ['required', 'string', Rule::exists('plans', 'id')], 'months' => ['required', 'integer', Rule::in(config('dokanos.billing.months'))]];
    }

    private function invoices()
    {
        return SubscriptionInvoice::where('tenant_id', $this->context->tenant()->id);
    }

    private function invoice(SubscriptionInvoice $invoice): array
    {
        $payment = $invoice->payments->first();

        return $invoice->only('id', 'number', 'months', 'amount', 'status', 'period_from', 'period_until', 'paid_at', 'created_at')
            + ['plan' => $invoice->plan_id, 'payment' => $payment ? $this->payment($payment) : null];
    }

    private function payment(SubscriptionPayment $payment): array
    {
        return $payment->only('id', 'gateway', 'status', 'amount', 'channel', 'transaction_id', 'note', 'created_at');
    }

    private function plans(): Collection
    {
        return Plan::orderBy('position')->get()->map(fn (Plan $plan) => $plan->only('id', 'name_bn', 'name_en', 'monthly_price', 'max_products', 'max_staff', 'monthly_sms', 'max_branches', 'monthly_questions', 'features'));
    }
}
