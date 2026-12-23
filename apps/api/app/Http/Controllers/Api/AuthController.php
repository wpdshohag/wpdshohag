<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\DomainRuleException;
use App\Http\Controllers\Controller;
use App\Models\Membership;
use App\Models\User;
use App\Services\OtpService;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

class AuthController extends Controller
{
    public function otp(Request $request, OtpService $otp)
    {
        $this->normalizePhone($request);
        $data = $request->validate([
            'phone' => ['required', self::phoneRule()],
            'purpose' => ['required', Rule::in(['register', 'reset'])],
        ]);

        return $this->data(['expires_in' => 300, 'test_code' => $otp->send($data['phone'], $data['purpose'])]);
    }

    public function register(Request $request, OtpService $otp)
    {
        $this->normalizePhone($request);
        $data = $request->validate([
            'phone' => ['required', self::phoneRule()],
            'code' => ['required', 'digits:6'],
            'name' => ['required', 'string', 'max:120'],
            'password' => ['required', Password::min(8)],
        ]);
        $otp->consume($data['phone'], 'register', $data['code']);

        // The caller has just proved they own this number, so saying it is taken reveals nothing new.
        if (User::where('phone', $data['phone'])->exists()) {
            throw new DomainRuleException('phone_taken', 'An account with this number already exists.', 409);
        }
        $user = User::create(['phone_verified_at' => now()] + collect($data)->except('code')->all());

        return $this->signIn($request, $user, 201);
    }

    public function login(Request $request)
    {
        $this->normalizePhone($request);
        $data = $request->validate(['phone' => ['required', 'string'], 'password' => ['required', 'string']]);
        $user = User::where('phone', $data['phone'])->first();

        // Always do one hash check, so timing does not reveal whether the number exists.
        $valid = Hash::check($data['password'], $user->password ?? '$2y$12$Q9sX0mXyYkO8pC4n3rJ0/uHc1m7sV7oVt0w3v2r1Kq9m0zq5yQF6S');
        if (! $user || ! $valid) {
            throw new DomainRuleException('login_failed', 'The number or password is wrong.');
        }

        return $this->signIn($request, $user);
    }

    public function resetPassword(Request $request, OtpService $otp)
    {
        $this->normalizePhone($request);
        $data = $request->validate([
            'phone' => ['required', self::phoneRule()],
            'code' => ['required', 'digits:6'],
            'password' => ['required', Password::min(8)],
        ]);
        $otp->consume($data['phone'], 'reset', $data['code']);
        $user = User::where('phone', $data['phone'])->first()
            ?? throw new DomainRuleException('otp_invalid', 'The code is wrong or has expired.');

        $user->forceFill(['password' => $data['password'], 'remember_token' => null])->save();
        DB::table('sessions')->where('user_id', $user->id)->delete();

        return $this->signIn($request, $user);
    }

    public function me(Request $request)
    {
        return $this->data($this->profile($request->user()));
    }

    public function update(Request $request)
    {
        $request->user()->update($request->validate([
            'name' => ['sometimes', 'string', 'max:120'],
            'language' => ['sometimes', Rule::in(['bn', 'en'])],
        ]));

        return $this->data($this->profile($request->user()));
    }

    public function logout(Request $request)
    {
        Auth::guard('web')->logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return response()->noContent();
    }

    private function signIn(Request $request, User $user, int $status = 200)
    {
        Auth::guard('web')->login($user, remember: true);
        $request->session()->regenerate();

        return $this->data($this->profile($user->fresh()), $status);
    }

    private function profile(User $user): array
    {
        TenantContext::identify($user->id);

        return $user->only('id', 'name', 'phone', 'language') + [
            'shops' => Membership::with('tenant')->where('user_id', $user->id)->where('is_active', true)->get()
                ->map(fn (Membership $m) => [
                    'id' => $m->tenant_id,
                    'name' => $m->tenant->name,
                    'business_type' => $m->tenant->business_type,
                    'role' => $m->role->value,
                    'permissions' => array_column($m->role->permissions(), 'value'),
                ])->all(),
        ];
    }
}
