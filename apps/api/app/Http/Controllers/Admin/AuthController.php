<?php

namespace App\Http\Controllers\Admin;

use App\Exceptions\DomainRuleException;
use App\Http\Controllers\Controller;
use App\Models\PlatformAdmin;
use App\Services\AdminSetup;
use App\Services\PlatformLog;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rules\Password;

class AuthController extends Controller
{
    public function __construct(private PlatformLog $log) {}

    public function login(Request $request)
    {
        $data = $request->validate(['email' => ['required', 'string', 'max:190'], 'password' => ['required', 'string', 'max:200']]);
        $admin = PlatformAdmin::where('email', mb_strtolower(trim($data['email'])))->first();
        // Always do one hash check, so timing does not reveal whether the address exists.
        $valid = Hash::check($data['password'], $admin->password ?? '$2y$12$Q9sX0mXyYkO8pC4n3rJ0/uHc1m7sV7oVt0w3v2r1Kq9m0zq5yQF6S');
        if (! $admin || ! $valid || ! $admin->is_active) {
            throw new DomainRuleException('login_failed', 'The address or password is wrong.');
        }
        // A person signed in to a shop in this browser is signed out of it. The two never mix.
        Auth::guard('web')->logout();
        Auth::guard('platform')->login($admin);
        $request->session()->regenerate();
        $admin->forceFill(['last_login_at' => now()])->save();
        $this->log->record('admin.signed_in');

        return $this->data($admin->only('id', 'name', 'email'));
    }

    /** The first account, made with the one-time link from the server. */
    public function setup(Request $request, AdminSetup $setup)
    {
        $data = $request->validate([
            'code' => ['required', 'string', 'max:100'], 'email' => ['required', 'email', 'max:190'],
            'name' => ['required', 'string', 'max:120'], 'password' => ['required', 'string', 'max:200', Password::min(12)],
        ]);
        $setup->redeem($data['code'], ['email' => mb_strtolower(trim($data['email'])), 'name' => $data['name'], 'password' => $data['password']]);

        return $this->login($request);
    }

    public function me(Request $request)
    {
        return $this->data($request->user('platform')->only('id', 'name', 'email'));
    }

    public function password(Request $request)
    {
        $data = $request->validate(['current' => ['required', 'string'], 'password' => ['required', Password::min(12), 'different:current']]);
        $admin = $request->user('platform');
        if (! Hash::check($data['current'], $admin->password)) {
            throw new DomainRuleException('password_wrong', 'The current password is wrong.');
        }
        $admin->forceFill(['password' => $data['password'], 'remember_token' => null])->save();
        $this->log->record('admin.password_changed');

        return $this->me($request);
    }

    public function logout(Request $request)
    {
        Auth::guard('platform')->logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return response()->noContent();
    }
}
