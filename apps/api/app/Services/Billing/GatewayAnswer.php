<?php

namespace App\Services\Billing;

/** What a gateway's server says about one attempt. */
final class GatewayAnswer
{
    /** @param array<string, mixed> $details */
    private function __construct(public readonly string $status, public readonly ?string $transactionId = null, public readonly array $details = []) {}

    public static function paid(string $transactionId, array $details = []): self
    {
        return new self('paid', $transactionId, $details);
    }

    /** The money may be there, but a person has to look first. */
    public static function waiting(?string $transactionId = null, array $details = []): self
    {
        return new self('waiting', $transactionId, $details);
    }

    public static function failed(array $details = []): self
    {
        return new self('failed', null, $details);
    }

    /** Nothing is known yet. */
    public static function unknown(): self
    {
        return new self('started');
    }
}
