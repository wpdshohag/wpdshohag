<?php

namespace App\Services\Billing;

use App\Exceptions\DomainRuleException;
use App\Models\SubscriptionPayment;
use App\Support\Decimal;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * SSLCOMMERZ hosted payment page, API version 4. See https://developer.sslcommerz.com/doc/v4/
 * A callback is only a hint that something happened. The result is always read from the validation API.
 */
final class SslCommerz implements PaymentGateway
{
    public function key(): string
    {
        return 'sslcommerz';
    }

    public function isReady(): bool
    {
        $config = $this->config();

        return filled($config['store_id']) && filled($config['store_password']) && filled($config['email']);
    }

    public function describe(): array
    {
        return ['test_mode' => $this->config()['sandbox']];
    }

    public function start(SubscriptionPayment $payment, array $input): ?string
    {
        $tenant = $payment->tenant;
        $back = fn (string $result) => url("/api/v1/billing/sslcommerz/{$result}");
        $plan = $payment->invoice->plan;
        try {
            $answer = Http::asForm()->timeout(15)->connectTimeout(5)->post($this->url('/gwprocess/v4/api.php'), $this->credentials() + [
                'total_amount' => $payment->amount, 'currency' => 'BDT', 'tran_id' => $payment->reference,
                'success_url' => $back('success'), 'fail_url' => $back('fail'), 'cancel_url' => $back('cancel'), 'ipn_url' => $back('ipn'),
                'product_name' => "Khatapati {$plan->name_en}, {$payment->invoice->months} month", 'product_category' => 'subscription',
                'product_profile' => 'non-physical-goods', 'shipping_method' => 'NO', 'num_of_item' => 1,
                'cus_name' => $input['name'], 'cus_phone' => $input['phone'], 'cus_email' => $this->config()['email'],
                'cus_add1' => mb_substr($tenant->address ?: 'Bangladesh', 0, 50), 'cus_city' => 'Dhaka', 'cus_postcode' => '1000', 'cus_country' => 'Bangladesh',
            ])->throw()->json();
        } catch (\Throwable $problem) {
            throw $this->unreachable($problem);
        }
        $page = $answer['GatewayPageURL'] ?? '';
        if (($answer['status'] ?? '') !== 'SUCCESS' || ! str_starts_with($page, 'https://')) {
            Log::warning('SSLCOMMERZ refused a session', ['payment' => $payment->id, 'reason' => $answer['failedreason'] ?? null]);
            throw new DomainRuleException('gateway_unreachable', 'The payment page did not open.', 422);
        }

        return $page;
    }

    public function check(SubscriptionPayment $payment, array $hint = []): GatewayAnswer
    {
        $found = $this->ask('/validator/api/merchantTransIDvalidationAPI.php', ['tran_id' => $payment->reference]);
        $tries = collect(is_array($found['element'] ?? null) ? $found['element'] : []);
        $record = $tries->first(fn ($try) => in_array($try['status'] ?? '', ['VALID', 'VALIDATED'], true));

        // The notice can arrive before the search knows the payment, so its validation ID is looked up as well.
        if (! $record && filled($hint['val_id'] ?? null)) {
            $record = $this->ask('/validator/api/validationserverAPI.php', ['val_id' => (string) $hint['val_id']]);
        }
        if (! $record || ! in_array($record['status'] ?? '', ['VALID', 'VALIDATED'], true)) {
            $last = $tries->last()['status'] ?? null;

            return in_array($last, ['FAILED', 'CANCELLED', 'EXPIRED'], true) ? GatewayAnswer::failed(['status' => $last]) : GatewayAnswer::unknown();
        }

        $details = array_intersect_key($record, array_flip(['val_id', 'bank_tran_id', 'card_type', 'amount', 'currency', 'currency_type', 'store_amount', 'tran_date', 'risk_level', 'risk_title']));
        // The payment page can also charge in another currency. "amount" is the taka value.
        $matches = ($record['tran_id'] ?? null) === $payment->reference && Decimal::of($record['amount'] ?? 0)->isEqualTo($payment->amount)
            && in_array($record['currency'] ?? 'BDT', ['BDT'], true);
        $transaction = (string) ($record['bank_tran_id'] ?? $record['val_id'] ?? '');
        if (! $matches || $transaction === '') {
            Log::error('SSLCOMMERZ payment does not match', ['payment' => $payment->id] + $details);

            return GatewayAnswer::waiting(details: $details + ['problem' => 'mismatch']);
        }

        return (string) ($record['risk_level'] ?? '0') === '0'
            ? GatewayAnswer::paid($transaction, $details)
            : GatewayAnswer::waiting($transaction, $details + ['problem' => 'risk']);
    }

    private function ask(string $path, array $query): array
    {
        try {
            return Http::timeout(15)->connectTimeout(5)->get($this->url($path), $query + $this->credentials() + ['format' => 'json', 'v' => 1])->throw()->json() ?? [];
        } catch (\Throwable $problem) {
            throw $this->unreachable($problem);
        }
    }

    /** The address holds the store password, so the original error is never logged or shown. */
    private function unreachable(\Throwable $problem): DomainRuleException
    {
        Log::warning('SSLCOMMERZ did not answer', ['kind' => $problem instanceof ConnectionException ? 'connection' : class_basename($problem)]);

        return new DomainRuleException('gateway_unreachable', 'The payment service did not answer.', 422);
    }

    private function credentials(): array
    {
        return ['store_id' => $this->config()['store_id'], 'store_passwd' => $this->config()['store_password']];
    }

    private function url(string $path): string
    {
        return ($this->config()['sandbox'] ? 'https://sandbox.sslcommerz.com' : 'https://securepay.sslcommerz.com').$path;
    }

    private function config(): array
    {
        return config('dokanos.billing.sslcommerz');
    }
}
