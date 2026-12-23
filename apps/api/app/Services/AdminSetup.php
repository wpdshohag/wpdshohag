<?php

namespace App\Services;

use App\Exceptions\DomainRuleException;
use App\Models\PlatformAdmin;
use App\Models\PlatformSetting;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Makes the first account of the platform panel without a terminal, for hosts that have none.
 * The code is written only to a private file on the server, works once and only while no account exists.
 */
final class AdminSetup
{
    private const SETTING = 'admin_setup';

    private const HOURS = 72;

    /** @return string|null the code, or null when an account already exists */
    public function issue(): ?string
    {
        if (PlatformAdmin::exists()) {
            PlatformSetting::write(self::SETTING, null);

            return null;
        }
        $code = Str::random(48);
        PlatformSetting::write(self::SETTING, ['hash' => hash('sha256', $code), 'until' => now()->addHours(self::HOURS)->toJSON()]);

        return $code;
    }

    /** @param array{email: string, name: string, password: string} $account */
    public function redeem(string $code, array $account): PlatformAdmin
    {
        return DB::transaction(function () use ($code, $account) {
            // One at a time, so a code cannot make two accounts.
            $setting = PlatformSetting::lockForUpdate()->find(self::SETTING)?->value;
            if (! $setting || now()->isAfter($setting['until']) || ! hash_equals($setting['hash'], hash('sha256', $code)) || PlatformAdmin::exists()) {
                throw new DomainRuleException('setup_invalid', 'This link does not work any more.');
            }
            PlatformSetting::write(self::SETTING, null);

            return PlatformAdmin::forceCreate($account + ['is_active' => true]);
        });
    }
}
