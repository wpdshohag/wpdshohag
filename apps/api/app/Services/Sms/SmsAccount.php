<?php

namespace App\Services\Sms;

use App\Models\PlatformSetting;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Facades\Crypt;

/** The platform's account at an SMS provider: typed in the panel, or else read from .env. */
final class SmsAccount
{
    public const PROVIDERS = ['bulksmsbd' => BulkSmsBd::class, 'smsnetbd' => SmsNetBd::class];

    private const SETTING = 'sms_account';

    public static function gateway(): ?SmsGateway
    {
        if ($saved = self::saved()) {
            return new (self::PROVIDERS[$saved['provider']])($saved['key'], $saved['sender']);
        }
        $driver = config('dokanos.sms.driver');
        if ($driver === 'log') {
            return app()->isProduction() ? null : new LogSms;
        }
        $key = config("dokanos.sms.{$driver}.key");

        return isset(self::PROVIDERS[$driver]) && filled($key) ? new (self::PROVIDERS[$driver])($key, config("dokanos.sms.{$driver}.sender")) : null;
    }

    /** True for a provider that reaches phones, not for the log. */
    public static function isReal(): bool
    {
        return ! in_array(self::gateway()?->name(), [null, 'log'], true);
    }

    /** What the panel may show. The key itself never leaves the server again. */
    public static function describe(): array
    {
        $saved = self::saved();

        return [
            'connected' => self::isReal(),
            'provider' => self::isReal() ? self::gateway()->name() : null,
            'typed_here' => $saved !== null,
            'key_end' => $saved ? substr($saved['key'], -4) : null,
            'sender' => $saved['sender'] ?? null,
        ];
    }

    public static function save(string $provider, string $key, ?string $sender): void
    {
        PlatformSetting::write(self::SETTING, ['provider' => $provider, 'key' => Crypt::encryptString($key), 'sender' => $sender]);
    }

    public static function forget(): void
    {
        PlatformSetting::write(self::SETTING, null);
    }

    /** @return array{provider: string, key: string, sender: ?string}|null */
    public static function saved(): ?array
    {
        $saved = PlatformSetting::read(self::SETTING);
        try {
            return $saved === null ? null : ['provider' => $saved['provider'], 'key' => Crypt::decryptString($saved['key']), 'sender' => $saved['sender']];
        } catch (DecryptException) {
            // The application key has changed, so the account must be typed again.
            return null;
        }
    }
}
