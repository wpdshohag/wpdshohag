<?php

namespace App\Services\Sms;

interface SmsGateway
{
    /** A short name, kept with each message. */
    public function name(): string;

    /** Taka left in the account, or null when there is no clear answer. */
    public function balance(): ?string;

    /**
     * Hands one message to the provider.
     *
     * @return string the provider's reference. It means accepted for sending, not delivered.
     *
     * @throws SmsRefused when the provider certainly did not take it
     * @throws SmsUncertain when no clear answer came back, so it may have been sent
     */
    public function send(string $phone, string $text): string;
}
