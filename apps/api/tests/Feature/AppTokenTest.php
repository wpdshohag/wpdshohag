<?php

use App\Models\User;
use Illuminate\Support\Facades\DB;

/** A phone sends no Referer and no cookies, so none of these requests has a session. */
function phoneLogin(string $phone = '01712345678', string $password = 'long-enough'): string
{
    app('auth')->forgetGuards();

    return test()->postJson('/api/v1/auth/login', ['phone' => $phone, 'password' => $password, 'device' => 'Symphony Z60'])->assertOk()->json('token');
}

function onPhone(string $token, string $method, string $path, array $data = [], array $headers = [])
{
    app('auth')->forgetGuards();

    return test()->json($method, "/api/v1/{$path}", $data, ['Authorization' => "Bearer {$token}"] + $headers);
}

beforeEach(fn () => $this->owner = User::create(['name' => 'Rahim', 'phone' => '01712345678', 'password' => 'long-enough']));

test('APP-1: the phone app signs in with a token, sells with it and signs out', function () {
    $shop = shop([], $this->owner);
    $token = phoneLogin();
    expect(DB::table('personal_access_tokens')->value('token'))->not->toContain(explode('|', $token)[1])
        ->and(DB::table('sessions')->count())->toBe(0);

    onPhone($token, 'GET', 'auth/me')->assertOk()->assertJsonPath('data.shops.0.id', $shop->id);
    $sale = ['client_id' => fake()->uuid(), 'invoice_discount' => '0', 'items' => [['variant_id' => null, 'name' => 'Rope', 'quantity' => '1', 'unit_price' => '20']], 'payments' => [['method' => 'cash', 'amount' => '20']]];
    onPhone($token, 'POST', 'sales', $sale, ['X-Shop-Id' => $shop->id])->assertCreated();

    onPhone($token, 'POST', 'auth/logout')->assertNoContent();
    onPhone($token, 'GET', 'auth/me')->assertUnauthorized();
});

test('APP-2: a token opens only the shops of its owner', function () {
    $other = shop();
    onPhone(phoneLogin(), 'GET', 'products', [], ['X-Shop-Id' => $other->id])->assertForbidden()->assertJsonPath('code', 'shop_not_available');
});

test('APP-3: a browser never gets a token', function () {
    $this->withHeader('Referer', 'http://localhost:8000')->postJson('/api/v1/auth/login', ['phone' => '01712345678', 'password' => 'long-enough'])
        ->assertOk()->assertJsonMissingPath('token');
    expect(DB::table('personal_access_tokens')->count())->toBe(0);
});

test('APP-4: a new password signs out the other phones and keeps the one it was changed on', function () {
    [$here, $lost] = [phoneLogin(), phoneLogin()];
    onPhone($here, 'POST', 'auth/change-password', ['current' => 'long-enough', 'password' => 'another-one'])->assertOk();
    onPhone($here, 'GET', 'auth/me')->assertOk();
    onPhone($lost, 'GET', 'auth/me')->assertUnauthorized();
});

test('APP-5: when the owner sets a new password for an employee, the phone of that employee is signed out', function () {
    $shop = shop([], $this->owner);
    $member = $shop->post('employees', ['name' => 'Ali', 'phone' => '01812345678', 'role' => 'cashier', 'password' => 'shop-chose'])->assertCreated()->json('data');
    $token = phoneLogin('01812345678', 'shop-chose');
    $shop->post("employees/{$member['id']}/password", ['password' => 'shop-again'])->assertOk();
    onPhone($token, 'GET', 'auth/me')->assertUnauthorized();
});

test('APP-6: the app learns which version is the newest', function () {
    $this->getJson('/api/v1/app')->assertOk()->assertJsonPath('data.version', config('dokanos.mobile.version'))->assertJsonPath('data.token_arrives', false);
    $this->withToken('any')->getJson('/api/v1/app')->assertJsonPath('data.token_arrives', true);
});
