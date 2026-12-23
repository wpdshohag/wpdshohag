<?php

use App\Exceptions\DomainRuleException;
use App\Models\OtpCode;
use App\Models\User;
use App\Services\OtpService;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Hash;

function otpFor(string $phone, string $purpose = 'register', string $code = '123456'): OtpCode
{
    return OtpCode::create(['phone' => $phone, 'purpose' => $purpose, 'code_hash' => Hash::make($code), 'expires_at' => now()->addMinutes(5)]);
}

beforeEach(fn () => $this->withHeader('Referer', 'http://localhost:8000'));

test('AUTH-1: an owner signs up with a phone number and a code used once', function () {
    $this->postJson('/api/v1/auth/otp', ['phone' => '01712345678', 'purpose' => 'register'])
        ->assertOk()->assertJsonPath('data.test_code', null);
    otpFor('01712345678');
    $body = ['phone' => '+8801712345678', 'code' => '123456', 'name' => 'Rahim', 'password' => 'long-enough'];

    $this->postJson('/api/v1/auth/register', $body)->assertCreated()->assertJsonPath('data.phone', '01712345678');
    $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.shops', []);
    $this->postJson('/api/v1/auth/register', $body)->assertStatus(422)->assertJsonPath('code', 'otp_invalid');
});

test('AUTH-1: a code stops working after five wrong tries or when expired', function () {
    $otp = otpFor('01712345678');
    $body = ['phone' => '01712345678', 'name' => 'Rahim', 'password' => 'long-enough'];
    $this->withoutMiddleware(ThrottleRequests::class);
    foreach (range(1, 5) as $_) {
        $this->postJson('/api/v1/auth/register', $body + ['code' => '000000'])->assertJsonPath('code', 'otp_invalid');
    }
    $this->postJson('/api/v1/auth/register', $body + ['code' => '123456'])->assertJsonPath('code', 'otp_invalid');

    $otp->update(['attempts' => 0, 'expires_at' => now()->subSecond()]);
    $this->postJson('/api/v1/auth/register', $body + ['code' => '123456'])->assertJsonPath('code', 'otp_invalid');
});

test('AUTH-2: login works, repeated failures are slowed and logout ends the session', function () {
    User::create(['name' => 'Rahim', 'phone' => '01712345678', 'password' => 'long-enough']);
    $this->postJson('/api/v1/auth/login', ['phone' => '01712345678', 'password' => 'long-enough'])->assertOk();
    $this->postJson('/api/v1/auth/logout')->assertNoContent();
    app('auth')->forgetGuards();
    $this->getJson('/api/v1/auth/me')->assertUnauthorized();

    foreach (range(1, 4) as $_) {
        $this->postJson('/api/v1/auth/login', ['phone' => '01712345678', 'password' => 'wrong'])->assertJsonPath('code', 'login_failed');
    }
    $this->postJson('/api/v1/auth/login', ['phone' => '01712345678', 'password' => 'long-enough'])->assertStatus(429);
});

test('AUTH-3: a reset needs a fresh code and never reveals whether a number exists', function () {
    User::create(['name' => 'Rahim', 'phone' => '01712345678', 'password' => 'old-password']);
    $known = $this->postJson('/api/v1/auth/otp', ['phone' => '01712345678', 'purpose' => 'reset'])->json();
    $unknown = $this->postJson('/api/v1/auth/otp', ['phone' => '01912345678', 'purpose' => 'reset'])->json();
    expect($known)->toBe($unknown);

    otpFor('01712345678', 'reset');
    $this->postJson('/api/v1/auth/password', ['phone' => '01712345678', 'code' => '123456', 'password' => 'new-password'])->assertOk();
    expect(Hash::check('new-password', User::first()->password))->toBeTrue();
});

test('a test site shows sign-up codes only, and production never does', function () {
    config(['dokanos.otp_driver' => 'screen']);
    expect($this->postJson('/api/v1/auth/otp', ['phone' => '01712345678', 'purpose' => 'register'])->json('data.test_code'))->toMatch('/^\d{6}$/');
    $this->postJson('/api/v1/auth/otp', ['phone' => '01812345678', 'purpose' => 'reset'])->assertStatus(409)->assertJsonPath('code', 'sms_not_connected');

    app()->detectEnvironment(fn () => 'production');
    expect(fn () => app(OtpService::class)->send('01912345678', 'register'))->toThrow(DomainRuleException::class, 'No SMS provider');
});

test('AUTH-6: the person who holds the number takes over an account that a shop made for them', function () {
    $shop = shop();
    $member = $shop->post('employees', ['name' => 'Ali', 'phone' => '01712345678', 'role' => 'cashier', 'password' => 'shop-chose'])->assertCreated()->json('data');
    app('auth')->forgetGuards();
    otpFor('01712345678');
    $this->postJson('/api/v1/auth/register', ['phone' => '01712345678', 'code' => '123456', 'name' => 'Ali Hasan', 'password' => 'ali-chose-1'])
        ->assertCreated()->assertJsonPath('data.shops.0.id', $shop->id)->assertJsonPath('data.must_change_password', false);
    $this->flushSession();
    $shop->post("employees/{$member['id']}/password", ['password' => 'shop-again'])->assertForbidden();
});
