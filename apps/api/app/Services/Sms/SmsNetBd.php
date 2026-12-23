<?php

namespace App\Services\Sms;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;

/** sms.net.bd. See https://sms.bd/api */
final class SmsNetBd implements SmsGateway
{
    public function __construct(private string $key, private ?string $sender) {}

    public function send(string $phone, string $text): string
    {
        try {
            $response = Http::asForm()->connectTimeout(5)->timeout(12)->post('https://api.sms.net.bd/sendsms', array_filter([
                'api_key' => $this->key, 'to' => $phone, 'msg' => $text, 'sender_id' => $this->sender,
            ]));
        } catch (ConnectionException) {
            throw new SmsUncertain('no_answer');
        }
        $error = $response->json('error');
        if ($error === null || $response->serverError()) {
            throw new SmsUncertain('http_'.$response->status());
        }
        if ((int) $error !== 0) {
            throw new SmsRefused('provider_'.(int) $error);
        }

        return (string) $response->json('data.request_id', '');
    }
}
