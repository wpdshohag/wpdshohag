<?php

namespace App\Services\Sms;

use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/** Writes messages to the server log. For local work and tests only. */
final class LogSms implements SmsGateway
{
    public function name(): string
    {
        return 'log';
    }

    public function balance(): ?string
    {
        return null;
    }

    public function send(string $phone, string $text): string
    {
        Log::info('SMS', compact('phone', 'text'));

        return (string) Str::uuid();
    }
}
