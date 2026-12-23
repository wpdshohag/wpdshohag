<?php

namespace App\Services\Billing;

use App\Exceptions\DomainRuleException;
use App\Models\PlatformSetting;
use App\Models\SubscriptionPayment;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

/** The shopkeeper sends money to the platform's bKash or Nagad number and types the transaction ID. A person checks it. */
final class ManualTransfer implements PaymentGateway
{
    public const SETTING = 'transfer_numbers';

    public function key(): string
    {
        return 'transfer';
    }

    public function isReady(): bool
    {
        return $this->numbers() !== [];
    }

    public function describe(): array
    {
        return ['numbers' => $this->numbers()];
    }

    public function start(SubscriptionPayment $payment, array $input): ?string
    {
        $channel = $input['channel'] ?? '';
        if (! isset($this->numbers()[$channel])) {
            throw new DomainRuleException('gateway_not_ready', 'This way of paying is not open.', 409);
        }
        try {
            DB::transaction(fn () => $payment->update([
                'status' => 'waiting', 'channel' => $channel, 'sender' => $input['sender'], 'transaction_id' => mb_strtoupper(trim($input['transaction_id'])),
            ]));
        } catch (UniqueConstraintViolationException) {
            throw new DomainRuleException('transaction_used', 'This transaction ID was already given.', 409);
        }

        return null;
    }

    public function check(SubscriptionPayment $payment, array $hint = []): GatewayAnswer
    {
        return $payment->status === 'waiting' ? GatewayAnswer::waiting($payment->transaction_id) : GatewayAnswer::unknown();
    }

    /** @return array<string, string> */
    private function numbers(): array
    {
        return array_filter(PlatformSetting::read(self::SETTING, []));
    }
}
