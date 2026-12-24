<?php

namespace App\Console\Commands;

use App\Models\Tenant;
use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Google checks an app behind a sign-in only with an account of its own, and its people cannot receive an SMS in Bangladesh.
 * The number starts with 012, which no operator uses: no code can be asked for it, so nobody can take the account over.
 */
class ReviewAccount extends Command
{
    protected $signature = 'dokanos:review-account {file : Where the number and password are kept. Keep it outside the site}';

    protected $description = 'Makes the account with an example shop that Google Play uses to check the app. Does nothing once there is one';

    private const PHONE = '01200000001';

    public function handle(DemoShop $demo): int
    {
        $file = $this->argument('file');
        // The password typed into Play Console must go on working, also when a reviewer tries out deleting the account.
        $password = is_file($file) && preg_match('/^password: (\S+)$/m', file_get_contents($file), $found) ? $found[1] : Str::password(14, symbols: false);
        $user = User::where('phone', self::PHONE)->first();
        if ($user && Tenant::query()->open()->kept()->where('owner_id', $user->id)->exists() && is_file($file)) {
            $this->info('The review account is ready.');

            return self::SUCCESS;
        }
        touch($file);
        chmod($file, 0600);
        file_put_contents($file, 'phone: '.self::PHONE."\npassword: {$password}\n");
        DB::transaction(function () use ($demo, &$user, $password) {
            $user ??= new User;
            $user->forceFill(['name' => 'Google Play Review', 'phone' => self::PHONE, 'password' => $password, 'phone_verified_at' => now()])->save();
            if (! Tenant::query()->open()->kept()->where('owner_id', $user->id)->exists()) {
                $demo->fill($user);
            }
        });
        $this->info("The review account is ready. Its number and password are in {$file}.");

        return self::SUCCESS;
    }
}
