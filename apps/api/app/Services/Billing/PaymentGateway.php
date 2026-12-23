<?php

namespace App\Services\Billing;

use App\Models\SubscriptionPayment;

/** A way to take money for a plan. Only a gateway's own server, or a person who saw the money, may confirm a payment. */
interface PaymentGateway
{
    public function key(): string;

    /** False while the credentials or the receiving number are missing. Such a gateway is not offered. */
    public function isReady(): bool;

    /** @return array<string, mixed> what the browser needs to offer it */
    public function describe(): array;

    /**
     * Begins one attempt. A gateway with its own page returns its address.
     *
     * @param  array<string, mixed>  $input
     */
    public function start(SubscriptionPayment $payment, array $input): ?string;

    /**
     * Asks the gateway's server what became of the attempt.
     *
     * @param  array<string, mixed>  $hint  values from a callback, used only to look the payment up
     */
    public function check(SubscriptionPayment $payment, array $hint = []): GatewayAnswer;
}
