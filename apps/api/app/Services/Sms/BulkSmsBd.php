<?php

namespace App\Services\Sms;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;

/** bulksmsbd.net. See the Developers page of its dashboard. */
final class BulkSmsBd implements SmsGateway
{
    private const ACCEPTED = 202;

    private const INTERNAL_ERROR = 1005;

    public function __construct(private string $key, private ?string $sender) {}

    public function name(): string
    {
        return 'bulksmsbd';
    }

    public function balance(): ?string
    {
        try {
            $balance = Http::asForm()->connectTimeout(4)->timeout(8)->post('https://bulksmsbd.net/api/getBalanceApi', ['api_key' => $this->key])->json('balance');
        } catch (ConnectionException) {
            return null;
        }

        return is_numeric($balance) ? (string) $balance : null;
    }

    public function send(string $phone, string $text): string
    {
        try {
            $response = Http::asForm()->connectTimeout(5)->timeout(12)->post('https://bulksmsbd.net/api/smsapi', [
                'api_key' => $this->key, 'senderid' => (string) $this->sender, 'number' => '88'.$phone, 'message' => $text,
            ]);
        } catch (ConnectionException) {
            throw new SmsUncertain('no_answer');
        }
        $code = (int) $response->json('response_code');
        if ($code === 0 || $code === self::INTERNAL_ERROR || $response->serverError()) {
            throw new SmsUncertain($code ? 'provider_'.$code : 'http_'.$response->status());
        }
        if ($code !== self::ACCEPTED) {
            throw new SmsRefused('provider_'.$code);
        }

        return (string) $response->json('message_id', '');
    }
}
