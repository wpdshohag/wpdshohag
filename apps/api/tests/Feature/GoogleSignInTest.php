<?php

use App\Models\OtpCode;
use App\Models\PlatformSetting;
use App\Models\User;
use App\Services\GoogleSignIn;
use Firebase\JWT\JWT;
use Illuminate\Http\Client\Factory;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;

const CLIENT = '123456789-khatapati.apps.googleusercontent.com';
const NONCE = 'a-random-word-of-this-phone';

/** A key pair like Google's. */
function googleKey(string $id = 'one'): array
{
    static $made = [];

    return $made[$id] ??= (function () use ($id) {
        openssl_pkey_export($pair = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]), $private);
        $rsa = openssl_pkey_get_details($pair)['rsa'];

        return ['private' => $private, 'public' => ['kid' => $id, 'kty' => 'RSA', 'alg' => 'RS256', 'use' => 'sig', 'n' => JWT::urlsafeB64Encode($rsa['n']), 'e' => JWT::urlsafeB64Encode($rsa['e'])]];
    })();
}

function googleToken(array $claims = [], string $key = 'one', ?string $signedBy = null): string
{
    return JWT::encode($claims + [
        'iss' => 'https://accounts.google.com', 'aud' => CLIENT, 'sub' => '1100', 'email' => 'rahim@example.test', 'name' => 'Rahim Mia', 'nonce' => NONCE, 'iat' => time(), 'exp' => time() + 3600,
    ], googleKey($signedBy ?? $key)['private'], 'RS256', $key);
}

function withGoogle(array $data = [], array $claims = [])
{
    app('auth')->forgetGuards();

    return test()->postJson('/api/v1/auth/google', $data + ['credential' => googleToken($claims), 'nonce' => NONCE, 'device' => 'Phone']);
}

function googleCode(string $phone): void
{
    OtpCode::create(['phone' => $phone, 'purpose' => 'google', 'code_hash' => Hash::make('123456'), 'expires_at' => now()->addMinutes(5)]);
}

beforeEach(function () {
    PlatformSetting::write(GoogleSignIn::SETTING, ['client_id' => CLIENT, 'android' => true]);
    Http::fake(['www.googleapis.com/*' => fn () => Http::response(['keys' => [googleKey()['public']]])]);
});

test('GOO-1: a new person proves a number once, and after that Google alone opens the shop', function () {
    withGoogle()->assertStatus(409)->assertJsonPath('code', 'google_new')->assertJsonPath('details.name', 'Rahim Mia');
    expect(User::count())->toBe(0);
    withGoogle(['phone' => '01712345678', 'code' => '000000'])->assertJsonPath('code', 'otp_invalid');

    googleCode('01712345678');
    withGoogle(['phone' => '+8801712345678', 'code' => '123456', 'name' => 'Rahim'])->assertCreated()
        ->assertJsonPath('data.phone', '01712345678')->assertJsonPath('data.name', 'Rahim')->assertJsonPath('data.google', 'rahim@example.test')->assertJsonPath('data.has_password', false);
    withGoogle()->assertOk()->assertJsonPath('data.phone', '01712345678');
    // No password was set, so none opens the account.
    foreach (['', '!', 'password'] as $guess) {
        $this->postJson('/api/v1/auth/login', ['phone' => '01712345678', 'password' => $guess])->assertStatus(422);
    }
});

test('GOO-2: the code opens the account that already has the number, with its shop and password', function () {
    $shop = shop();
    $shop->user->forceFill(['phone_verified_at' => now()])->save();
    googleCode($shop->user->phone);
    withGoogle(['phone' => $shop->user->phone, 'code' => '123456', 'name' => 'Other'])->assertOk()
        ->assertJsonPath('data.name', 'Owner')->assertJsonPath('data.shops.0.id', $shop->id)->assertJsonPath('data.has_password', true);

    googleCode($shop->user->phone);
    withGoogle(['phone' => $shop->user->phone, 'code' => '123456'], ['sub' => '2200'])->assertStatus(409)->assertJsonPath('code', 'google_other');
    expect($shop->user->fresh()->google_id)->toBe('1100');
});

test('GOO-3: an employee whose account a shop made takes it over, and the password of the shop ends', function () {
    $shop = shop();
    $shop->post('employees', ['name' => 'Ali', 'phone' => '01812345678', 'role' => 'cashier', 'password' => 'shop-chose'])->assertCreated();
    $token = User::firstWhere('phone', '01812345678')->createToken('Old')->plainTextToken;
    googleCode('01812345678');
    withGoogle(['phone' => '01812345678', 'code' => '123456'])->assertCreated()->assertJsonPath('data.must_change_password', false)->assertJsonPath('data.shops.0.id', $shop->id);
    $this->postJson('/api/v1/auth/login', ['phone' => '01812345678', 'password' => 'shop-chose'])->assertJsonPath('code', 'login_failed');
    app('auth')->forgetGuards();
    $this->withToken($token)->getJson('/api/v1/auth/me')->assertUnauthorized();
});

test('GOO-4: a statement that is not from Google, not for us, old or replayed opens nothing', function () {
    $user = User::create(['name' => 'Rahim', 'phone' => '01712345678', 'password' => 'long-enough']);
    $user->forceFill(['google_id' => '1100'])->save();
    withGoogle()->assertOk();
    foreach ([
        ['aud' => 'someone-else.apps.googleusercontent.com'], ['iss' => 'https://evil.example'], ['nonce' => 'another-word-altogether'], ['nonce' => null],
        ['exp' => time() - 120], ['sub' => ''],
    ] as $claims) {
        withGoogle([], $claims)->assertStatus(422)->assertJsonPath('code', 'google_failed');
    }
    $this->travel(2)->minutes();
    foreach ([googleToken(signedBy: 'two'), googleToken(key: 'two'), 'nonsense', 'a.b.c', JWT::encode(['sub' => '1100', 'aud' => CLIENT, 'nonce' => NONCE], str_repeat('k', 64), 'HS256', 'one')] as $credential) {
        withGoogle(['credential' => $credential])->assertStatus(422)->assertJsonPath('code', 'google_failed');
    }
});

test('GOO-5: new keys of Google are fetched once when one is not known, and no answer from Google is said as such', function () {
    User::create(['name' => 'Rahim', 'phone' => '01712345678', 'password' => 'long-enough'])->forceFill(['google_id' => '1100'])->save();
    Cache::put('google.keys', ['keys' => [googleKey('old')['public']]]);
    withGoogle()->assertOk();
    withGoogle(['credential' => googleToken(key: 'unknown')])->assertJsonPath('code', 'google_failed');
    Http::assertSentCount(1);

    Cache::flush();
    Http::swap(new Factory);
    Http::fake(['*' => Http::response('', 500)]);
    withGoogle()->assertStatus(503)->assertJsonPath('code', 'google_unreachable');
});

test('GOO-6: linking asks for the password, and a Google account belongs to one person', function () {
    $shop = shop();
    $shop->user->refresh();
    $body = ['credential' => googleToken(), 'nonce' => NONCE];
    $shop->call('PUT', 'auth/google', $body + ['password' => 'wrong'])->assertJsonPath('code', 'password_wrong');
    $shop->call('PUT', 'auth/google', $body + ['password' => 'secret-pass'])->assertOk()->assertJsonPath('data.google', 'rahim@example.test');
    shop()->call('PUT', 'auth/google', $body + ['password' => 'secret-pass'])->assertStatus(409)->assertJsonPath('code', 'google_taken');
    $shop->user->refresh();
    $shop->call('DELETE', 'auth/google')->assertOk()->assertJsonPath('data.google', null);
    withGoogle()->assertJsonPath('code', 'google_new');
});

test('GOO-7: without a password one can be chosen, and only then may Google go', function () {
    $user = (new User)->forceFill(['name' => 'Rahim', 'phone' => '01712345678', 'password' => null, 'google_id' => '1100', 'phone_verified_at' => now()]);
    $user->save();
    $call = fn (string $method, string $path, array $data = []) => $this->actingAs($user->fresh(), 'web')->json($method, "/api/v1/{$path}", $data);
    $call('DELETE', 'auth/google')->assertStatus(409)->assertJsonPath('code', 'password_missing');
    $call('POST', 'auth/change-password', ['password' => 'my-own-word'])->assertOk()->assertJsonPath('data.has_password', true);
    $call('POST', 'auth/change-password', ['password' => 'yet-another'])->assertStatus(422);
    $call('DELETE', 'auth/google')->assertOk();
});

test('GOO-7: a browser stays signed in without a password, and after choosing one', function () {
    $this->withHeader('Referer', 'http://localhost:8000');
    googleCode('01712345678');
    $body = ['credential' => googleToken(), 'nonce' => NONCE];
    $this->postJson('/api/v1/auth/google', $body + ['phone' => '01712345678', 'code' => '123456'])->assertCreated()->assertJsonMissingPath('token')->assertJsonPath('data.name', 'Rahim Mia');
    $me = function () {
        app('auth')->forgetGuards();

        return $this->getJson('/api/v1/auth/me')->assertOk();
    };
    $me();
    $me();
    $this->postJson('/api/v1/auth/change-password', ['password' => 'my-own-word'])->assertOk();
    $me()->assertJsonPath('data.has_password', true);
});

test('GOO-8: a reset by SMS and a deleted account both cut the Google account off', function () {
    $user = User::create(['name' => 'Rahim', 'phone' => '01712345678', 'password' => 'long-enough']);
    $user->forceFill(['google_id' => '1100', 'google_email' => 'rahim@example.test'])->save();
    OtpCode::create(['phone' => '01712345678', 'purpose' => 'reset', 'code_hash' => Hash::make('123456'), 'expires_at' => now()->addMinutes(5)]);
    $this->postJson('/api/v1/auth/password', ['phone' => '01712345678', 'code' => '123456', 'password' => 'new-password', 'device' => 'Phone'])->assertOk()->assertJsonPath('data.google', null);

    $user->forceFill(['google_id' => '1100', 'google_email' => 'rahim@example.test'])->save();
    askToDelete('01712345678', 'new-password')->assertOk();
    $this->travel(15)->days();
    $this->artisan('dokanos:daily')->assertSuccessful();
    expect($user->fresh())->google_id->toBeNull()->google_email->toBeNull();
});

test('GOO-9: asking whether Google is on uses up none of the tries a person has for other things', function () {
    $shop = shop();
    $shop->user->refresh();
    foreach (range(1, 15) as $_) {
        $shop->get('app')->assertOk();
    }
    $shop->post('auth/change-password', ['current' => 'secret-pass', 'password' => 'another-one'])->assertOk();
});

test('GOO-9: the platform turns it on with a client ID, and everyone sees that it is on', function () {
    $admin = platformAdmin();
    $admin('PUT', 'settings/google', ['client_id' => 'GOCSPX-a-secret', 'android' => false])->assertStatus(422);
    $admin('PUT', 'settings/google', ['client_id' => CLIENT, 'android' => false])->assertOk()->assertJsonPath('data.google.client_id', CLIENT);
    $this->getJson('/api/v1/app')->assertJsonPath('data.google.client_id', CLIENT)->assertJsonPath('data.google.android', false);
    $admin('PUT', 'settings/google', ['client_id' => null, 'android' => false])->assertOk();
    $this->getJson('/api/v1/app')->assertJsonPath('data.google', null);
    withGoogle()->assertStatus(409)->assertJsonPath('code', 'google_off');
});
