<?php

namespace App\Services;

use App\Exceptions\DomainRuleException;
use App\Models\Tenant;
use App\Models\User;
use App\Support\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Deletes a person's account at their own request, as Google Play demands of an app in which people sign up.
 *
 * Nothing is lost at once: signing in within two weeks takes the request back. After that the shops this person owns
 * are erased with all their records. In a shop of someone else the records stay, without this person's name.
 */
final class AccountEraser
{
    /** The privacy and deletion pages of the website name this number too. */
    public const DAYS = 14;

    private const NAME = 'মুছে ফেলা অ্যাকাউন্ট';

    public function __construct(private ShopEraser $shops, private PlatformLog $log) {}

    public function request(User $user): void
    {
        $user->forceFill(['delete_after' => now()->addDays(self::DAYS), 'remember_token' => null])->save();
        $user->signOutEverywhere();
    }

    /** False when the person came back in time. */
    public function erase(string $userId): bool
    {
        return DB::transaction(function () use ($userId) {
            $user = User::whereKey($userId)->lockForUpdate()->first();
            if (! $user?->delete_after?->isPast()) {
                return false;
            }
            foreach (Tenant::query()->open()->kept()->where('owner_id', $user->id)->get() as $shop) {
                $shop->forceFill(['blocked_at' => $shop->blocked_at ?? now()])->save();
                $erased = $this->shops->erase($shop->id, $shop->name);
                // The shop's name was theirs to take back, so the log does not keep it.
                $this->log->record('shop.erased', $shop->id, ['sales' => $erased['sales'], 'reason' => 'The owner deleted their account']);
            }
            $this->leaveOtherShops($user);
            DB::table('otp_codes')->where('phone', $user->phone)->delete();
            $user->signOutEverywhere();
            // The row stays, because records of other shops point to it. Nobody can sign in to it: the number is not one.
            $user->forceFill([
                'name' => self::NAME, 'phone' => 'x'.Str::lower(Str::random(13)), 'password' => Str::random(40), 'phone_verified_at' => null,
                'managed_by' => null, 'must_change_password' => false, 'remember_token' => null, 'delete_after' => null,
                'google_id' => null, 'google_email' => null,
            ])->save();

            return true;
        });
    }

    /** @return array{erased: int, failed: int} */
    public function eraseDue(): array
    {
        $result = ['erased' => 0, 'failed' => 0];
        foreach (User::where('delete_after', '<=', now())->orderBy('id')->pluck('id') as $id) {
            try {
                $result['erased'] += (int) $this->erase($id);
            } catch (DomainRuleException $problem) {
                // A payment of the shop is not settled yet. The next round tries again.
                $result['failed']++;
                logger()->warning('An account could not be deleted yet', ['user' => $id, 'problem' => $problem->getMessage()]);
            } catch (\Throwable $problem) {
                $result['failed']++;
                report($problem);
            }
        }

        return $result;
    }

    private function leaveOtherShops(User $user): void
    {
        TenantContext::identify($user->id);
        foreach (DB::table('tenant_user_memberships')->where('user_id', $user->id)->pluck('tenant_id') as $shop) {
            TenantContext::within($shop, fn () => DB::table('tenant_user_memberships')->where('tenant_id', $shop)->where('user_id', $user->id)
                ->update(['is_active' => false, 'is_invited' => false, 'updated_at' => now()]));
        }
        TenantContext::identify('');
    }
}
