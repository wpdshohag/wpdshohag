<?php

namespace App\Services;

use App\Exceptions\DomainRuleException;
use App\Models\OtpCode;
use App\Models\User;
use App\Services\Sms\SmsAccount;
use App\Services\Sms\SmsService;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;

/**
 * One-time codes. Drivers:
 *  - log:    the code goes to the server log (local development)
 *  - sms:    the code goes out through the connected SMS provider
 *  - screen: sign-up codes are returned to the browser (test sites without SMS); refused in production
 */
final class OtpService
{
    private const TTL_MINUTES = 5;

    private const MAX_ATTEMPTS = 5;

    public function __construct(private SmsService $sms) {}

    /** Once a real SMS account is connected, codes go to the phone, also on a test site that showed them on screen. */
    public function driver(): string
    {
        $set = config('dokanos.otp_driver');

        return $set !== 'log' && SmsAccount::isReal() ? 'sms' : $set;
    }

    /** @return string|null the code, only when it may be shown on screen */
    public function send(string $phone, string $purpose): ?string
    {
        $driver = $this->driver();
        $allowed = match ($driver) {
            'log' => app()->environment('local', 'testing'),
            // Showing a reset code would let anyone take over any account.
            'screen' => ! app()->isProduction() && ($purpose === 'register' || ($purpose === 'google' && ! User::where('phone', $phone)->exists())),
            'sms' => $this->sms->isConnected(),
            default => false,
        };
        if (! $allowed) {
            throw new DomainRuleException('sms_not_connected', 'No SMS provider is connected, so a code cannot be sent.', 409);
        }

        $code = (string) random_int(100000, 999999);
        OtpCode::query()->where(compact('phone', 'purpose'))->whereNull('consumed_at')->update(['consumed_at' => now()]);
        OtpCode::create([
            'phone' => $phone,
            'purpose' => $purpose,
            'code_hash' => Hash::make($code),
            'expires_at' => now()->addMinutes(self::TTL_MINUTES),
        ]);

        if ($driver === 'sms') {
            $this->sms->sendCode($phone, $code);

            return null;
        }
        if ($driver === 'log') {
            Log::info('OTP code', compact('phone', 'purpose', 'code'));

            return null;
        }

        return $code;
    }

    public function consume(string $phone, string $purpose, string $code): void
    {
        $otp = OtpCode::query()->where(compact('phone', 'purpose'))
            ->whereNull('consumed_at')->where('expires_at', '>', now())->latest()->first();

        // The attempt is counted before the check, atomically, so parallel guesses cannot pass the limit.
        $counted = $otp && OtpCode::whereKey($otp->id)->where('attempts', '<', self::MAX_ATTEMPTS)->increment('attempts');
        if (! $counted || ! Hash::check($code, $otp->code_hash)
            || ! OtpCode::whereKey($otp->id)->whereNull('consumed_at')->update(['consumed_at' => now()])) {
            throw new DomainRuleException('otp_invalid', 'The code is wrong or has expired.');
        }
    }
}
