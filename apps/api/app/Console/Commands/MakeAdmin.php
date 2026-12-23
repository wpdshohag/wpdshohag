<?php

namespace App\Console\Commands;

use App\Models\PlatformAdmin;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rules\Password;

class MakeAdmin extends Command
{
    protected $signature = 'dokanos:admin {email} {--off : Switch the account off}';

    protected $description = 'Adds an account for the platform panel at /admin, or sets a new password for one';

    public function handle(): int
    {
        $email = mb_strtolower(trim($this->argument('email')));
        $admin = PlatformAdmin::where('email', $email)->first();
        if ($this->option('off')) {
            $admin?->forceFill(['is_active' => false])->save();
            $this->info($admin ? 'Switched off.' : 'There is no such account.');

            return self::SUCCESS;
        }
        $name = $admin?->name ?? $this->ask('Name');
        // Typed, not given as an option, so it does not end up in the shell history.
        $password = $this->secret('Password, at least 12 characters');
        if ($password !== $this->secret('The same password again')) {
            $this->error('The passwords differ.');

            return self::FAILURE;
        }
        $check = Validator::make(compact('email', 'name', 'password'), ['email' => ['required', 'email', 'max:190'], 'name' => ['required', 'max:120'], 'password' => ['required', Password::min(12)]]);
        if ($check->fails()) {
            foreach ($check->errors()->all() as $message) {
                $this->error($message);
            }

            return self::FAILURE;
        }
        ($admin ?? new PlatformAdmin)->forceFill(compact('email', 'name', 'password') + ['is_active' => true])->save();
        $this->info('Saved. Sign in at '.url('/admin'));

        return self::SUCCESS;
    }
}
