<?php

namespace App\Exceptions;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/** A business rule refused the request. The client translates the stable code. */
final class DomainRuleException extends RuntimeException
{
    /** @param array<string, mixed> $details */
    public function __construct(
        public readonly string $errorCode,
        string $message,
        public readonly int $status = 422,
        public readonly array $details = [],
    ) {
        parent::__construct($message);
    }

    public function render(): JsonResponse
    {
        return response()->json(array_filter([
            'code' => $this->errorCode,
            'message' => $this->getMessage(),
            'details' => $this->details,
        ]), $this->status);
    }

    public function report(): bool
    {
        return true;
    }
}
