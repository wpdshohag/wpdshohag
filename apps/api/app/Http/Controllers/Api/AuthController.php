<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\DomainRuleException;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\Membership;
use App\Models\User;
use App\Services\AccountEraser;
use App\Services\Audit;
use App\Services\GoogleSignIn;
use App\Services\OtpService;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;
use Laravel\Sanctum\PersonalAccessToken;

class AuthController extends Controller
{
    public function otp(Request $request, OtpService $otp)
    {
        $this->normalizePhone($request);
        $data = $request->validate([
            'phone' => ['required', self::phoneRule()],
            'purpose' => ['required', Rule::in(['register', 'reset', 'google'])],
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
        $user = User::where('phone', $data['phone'])->first();
        if ($user?->phone_verified_at) {
            throw new DomainRuleException('phone_taken', 'An account with this number already exists.', 409);
        }
        $details = ['phone_verified_at' => now(), 'managed_by' => null, 'must_change_password' => false] + collect($data)->except('code')->all();
        if ($user) {
            // A shop made this account for an employee. The person who holds the number takes it over.
            $user->forceFill($details + ['remember_token' => null, 'google_id' => null, 'google_email' => null])->save();
            $user->signOutEverywhere();
        } else {
            $user = User::create($details);
        }

        return $this->signIn($request, $user, 201);
    }

    public function login(Request $request)
    {
        $this->normalizePhone($request);
        $data = $request->validate(['phone' => ['required', 'string'], 'password' => ['required', 'string']]);

        return $this->signIn($request, $this->whoKnows($data['phone'], $data['password']));
    }

    /**
     * Signs in with Google. A Google account nobody has here yet must first prove a mobile number with a code, because
     * shops, staff and SMS all go by the number. That code is worth as much as a password reset, so it may also open the
     * account that already has the number.
     */
    public function google(Request $request, GoogleSignIn $google, OtpService $otp)
    {
        $this->normalizePhone($request);
        $data = $request->validate([
            'credential' => ['required', 'string', 'max:4096'], 'nonce' => ['required', 'string', 'min:16', 'max:128'],
            'phone' => ['sometimes', 'required', self::phoneRule()],
            'code' => ['required_with:phone', 'digits:6'],
            'name' => ['sometimes', 'nullable', 'string', 'max:120'],
        ]);
        $person = $google->identify($data['credential'], $data['nonce']);
        $link = ['google_id' => $person['id'], 'google_email' => $person['email']];
        if ($user = User::where('google_id', $person['id'])->first()) {
            $user->forceFill($link)->save();

            return $this->signIn($request, $user);
        }
        if (! isset($data['phone'])) {
            throw new DomainRuleException('google_new', 'This Google account needs a mobile number first.', 409, ['name' => $person['name'] ?? '']);
        }
        $otp->consume($data['phone'], 'google', $data['code']);

        $user = User::where('phone', $data['phone'])->first();
        if ($user?->phone_verified_at) {
            if ($user->google_id !== null) {
                throw new DomainRuleException('google_other', 'This number already signs in with another Google account.', 409);
            }
            $user->forceFill($link)->save();

            return $this->signIn($request, $user);
        }
        $details = $link + ['name' => ($data['name'] ?? null) ?: ($person['name'] ?? $data['phone']), 'phone' => $data['phone'], 'password' => null, 'phone_verified_at' => now(), 'managed_by' => null, 'must_change_password' => false, 'remember_token' => null];
        // A shop may have made this account for an employee. The person who holds the number takes it over.
        $user ??= new User;
        $user->forceFill($details)->save();
        $user->signOutEverywhere();

        return $this->signIn($request, $user, 201);
    }

    /** An unlocked phone on the counter is not enough to give someone else's Google account the keys, so this asks for the password. */
    public function linkGoogle(Request $request, GoogleSignIn $google)
    {
        $data = $request->validate(['credential' => ['required', 'string', 'max:4096'], 'nonce' => ['required', 'string', 'min:16', 'max:128'], 'password' => ['required', 'string']]);
        $user = $request->user();
        $user->mustHavePassword();
        if (! Hash::check($data['password'], $user->password)) {
            throw new DomainRuleException('password_wrong', 'The current password is wrong.');
        }
        $person = $google->identify($data['credential'], $data['nonce']);
        if (User::where('google_id', $person['id'])->whereKeyNot($user->id)->exists()) {
            throw new DomainRuleException('google_taken', 'This Google account belongs to another account here.', 409);
        }
        $user->forceFill(['google_id' => $person['id'], 'google_email' => $person['email']])->save();

        return $this->data($this->profile($user));
    }

    public function unlinkGoogle(Request $request)
    {
        $user = $request->user();
        // Without either there would be no way in but an SMS.
        $user->mustHavePassword();
        $user->forceFill(['google_id' => null, 'google_email' => null])->save();

        return $this->data($this->profile($user));
    }

    /**
     * Asks to delete an account. It takes the number and the password instead of a sign-in, so the public page does it
     * too, for someone who no longer has the app.
     */
    public function delete(Request $request, AccountEraser $eraser)
    {
        $this->normalizePhone($request);
        $data = $request->validate(['phone' => ['required', 'string'], 'password' => ['required', 'string']]);
        $eraser->request($this->whoKnows($data['phone'], $data['password']));

        return $this->data(['days' => AccountEraser::DAYS]);
    }

    private function whoKnows(string $phone, string $password): User
    {
        $user = User::where('phone', $phone)->first();

        // Always do one hash check, so timing does not reveal whether the number exists.
        $valid = Hash::check($password, $user->password ?? '$2y$12$Q9sX0mXyYkO8pC4n3rJ0/uHc1m7sV7oVt0w3v2r1Kq9m0zq5yQF6S');
        if (! $user || ! $valid) {
            throw new DomainRuleException('login_failed', 'The number or password is wrong.');
        }

        return $user;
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

        $user->forceFill(['password' => $data['password'], 'remember_token' => null, 'phone_verified_at' => now(), 'managed_by' => null, 'must_change_password' => false,
            // Whoever got in before must not keep a way back through a Google account of theirs.
            'google_id' => null, 'google_email' => null])->save();
        $user->signOutEverywhere();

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

    public function changePassword(Request $request)
    {
        $data = $request->validate(['current' => [Rule::requiredIf($request->user()->password !== null), 'nullable', 'string'], 'password' => ['required', Password::min(8), 'different:current']]);
        $user = $request->user();
        if ($user->password !== null && ! Hash::check($data['current'], $user->password)) {
            throw new DomainRuleException('password_wrong', 'The current password is wrong.');
        }
        $user->forceFill(['password' => $data['password'], 'must_change_password' => false, 'remember_token' => null])->save();
        $token = $user->currentAccessToken();
        $user->signOutEverywhere($request->hasSession() ? $request->session()->getId() : null, $token instanceof PersonalAccessToken ? $token : null);

        return $this->data($this->profile($user));
    }

    /** Answers a shop that wants to add an account which already exists. */
    public function answerInvitation(Request $request, TenantContext $context, Audit $audit)
    {
        $data = $request->validate(['shop_id' => ['required', 'uuid'], 'accept' => ['required', 'boolean']]);
        $user = $request->user();
        TenantContext::identify($user->id);
        $membership = Membership::with('tenant')->where('user_id', $user->id)->where('tenant_id', $data['shop_id'])
            ->where('is_active', true)->where('is_invited', true)->first()
            ?? throw new DomainRuleException('invitation_gone', 'This invitation is no longer open.', 404);
        try {
            $context->enter($membership->tenant, $membership->role, []);
            $membership->update(['is_invited' => false, 'is_active' => $data['accept']]);
            $audit->record($data['accept'] ? 'employee.accepted' : 'employee.declined', $membership, ['name' => $user->name]);
        } finally {
            $context->leave();
        }
        if ($data['accept']) {
            $user->forceFill(['managed_by' => null])->save();
        }

        return $this->data($this->profile($user));
    }

    public function logout(Request $request)
    {
        $token = $request->user()->currentAccessToken();
        if ($token instanceof PersonalAccessToken) {
            $token->delete();

            return response()->noContent();
        }
        Auth::guard('web')->logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return response()->noContent();
    }

    /** A browser gets a session cookie. The phone app names its device and gets a token instead. */
    private function signIn(Request $request, User $user, int $status = 200)
    {
        // Coming back takes back a request to delete the account. The page where they asked says so.
        if ($user->delete_after) {
            $user->forceFill(['delete_after' => null])->save();
        }
        if ($request->filled('device')) {
            $device = $request->validate(['device' => ['string', 'max:80']])['device'];

            return response()->json(['data' => $this->profile($user->fresh()), 'token' => $user->createToken($device)->plainTextToken], $status);
        }
        Auth::guard('web')->login($user, remember: true);
        $request->session()->regenerate();

        return $this->data($this->profile($user->fresh()), $status);
    }

    /** The open branches this member may work in, the main one first. */
    private function branches(Membership $member): array
    {
        $context = app(TenantContext::class);
        $context->enter($member->tenant, $member->role, []);
        try {
            return Branch::where('is_active', true)->when($member->branch_id, fn ($q, $id) => $q->whereKey($id))
                ->orderByDesc('is_main')->orderBy('name')->get()->map->only('id', 'name')->all();
        } finally {
            $context->leave();
            TenantContext::identify($member->user_id);
        }
    }

    private function profile(User $user): array
    {
        TenantContext::identify($user->id);

        $memberships = Membership::with('tenant')->where('user_id', $user->id)->where('is_active', true)->get();
        [$closed, $memberships] = $memberships->partition(fn (Membership $m) => $m->tenant->archived_at !== null);

        return $user->only('id', 'name', 'phone', 'language', 'must_change_password') + [
            'has_password' => $user->password !== null,
            'google' => $user->google_id === null ? null : ($user->google_email ?? 'Google'),
            'invitations' => $memberships->where('is_invited', true)->map(fn (Membership $m) => ['shop_id' => $m->tenant_id, 'name' => $m->tenant->name, 'role' => $m->role->value])->values()->all(),
            'shops' => $memberships->where('is_invited', false)
                ->map(fn (Membership $m) => [
                    'id' => $m->tenant_id,
                    'name' => $m->tenant->name,
                    'business_type' => $m->tenant->business_type,
                    'logo' => $m->tenant->logo_id,
                    'role' => $m->role->value,
                    'permissions' => array_column($m->allowed(), 'value'),
                    'branches' => $this->branches($m),
                    // Closed books of the same shop, so a device that still has them open finds its way here.
                    'earlier' => $closed->filter(fn (Membership $c) => ($c->tenant->first_id ?? $c->tenant_id) === ($m->tenant->first_id ?? $m->tenant_id))->pluck('tenant_id')->values()->all(),
                ])->values()->all(),
        ];
    }
}
