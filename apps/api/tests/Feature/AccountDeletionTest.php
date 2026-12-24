<?php

use App\Models\PlatformSetting;
use App\Models\User;
use Illuminate\Support\Facades\DB;

test('DEL-1: an owner asks without signing in, and two weeks later the account and the shop are gone', function () {
    $shop = shop(['name' => 'Karim Store']);
    $shop->sell($shop->product(), '1', ['customer_id' => $shop->customer(['name' => 'Rahima', 'phone' => '01811111111'])['id']])->assertCreated();
    $phone = $shop->user->phone;
    $token = $shop->user->createToken('phone')->plainTextToken;

    askToDelete($phone, 'wrong')->assertStatus(422)->assertJsonPath('code', 'login_failed');
    askToDelete($phone)->assertOk()->assertJsonPath('data.days', 14);
    app('auth')->forgetGuards();
    $this->withToken($token)->getJson('/api/v1/auth/me')->assertUnauthorized();
    $this->flushHeaders();

    $this->travel(13)->days();
    $this->artisan('dokanos:daily')->assertSuccessful();
    expect($shop->user->fresh()->phone)->toBe($phone)->and($shop->inside(fn () => DB::table('customers')->count()))->toBe(1);

    $this->travel(2)->days();
    $this->artisan('dokanos:daily')->assertSuccessful();
    expect($shop->user->fresh())->phone->not->toBe($phone)->name->toBe('মুছে ফেলা অ্যাকাউন্ট')->delete_after->toBeNull();
    foreach (['customers', 'sales', 'ledger_entries', 'products', 'tenant_user_memberships'] as $table) {
        expect($shop->inside(fn () => DB::table($table)->count()))->toBe(0);
    }
    expect(DB::table('tenants')->where('id', $shop->id)->value('name'))->toBe('মুছে ফেলা দোকান');
    platformAdmin()('GET', 'events')->assertJsonPath('data.0.action', 'shop.erased')->assertJsonMissing(['name' => 'Karim Store']);
    // The number is free again.
    expect(User::where('phone', $phone)->exists())->toBeFalse();
    askToDelete($phone)->assertStatus(422);
});

test('DEL-2: signing in within the two weeks keeps everything', function () {
    $shop = shop();
    askToDelete($shop->user->phone)->assertOk();
    $this->travel(5)->days();
    $this->postJson('/api/v1/auth/login', ['phone' => $shop->user->phone, 'password' => 'secret-pass', 'device' => 'Phone'])->assertOk()->assertJsonPath('data.shops.0.id', $shop->id);
    $this->travel(20)->days();
    $this->artisan('dokanos:daily')->assertSuccessful();
    expect($shop->user->fresh()->phone)->toBe($shop->user->phone);
    $shop->get('shop')->assertOk();
});

test('DEL-3: when an employee goes, the shop keeps its sales and loses nothing', function () {
    $shop = shop();
    $cashier = $shop->as('cashier');
    $rice = $shop->product();
    $cashier->sell($rice, '1', ['payments' => [['method' => 'cash', 'amount' => '102']]])->assertCreated();
    askToDelete($cashier->user->phone)->assertOk();
    $this->travel(15)->days();
    $this->artisan('dokanos:daily')->assertSuccessful();

    $cashier->get('products')->assertForbidden();
    expect($shop->get('sales')->assertOk()->json('data'))->toHaveCount(1)
        ->and($cashier->user->fresh()->name)->toBe('মুছে ফেলা অ্যাকাউন্ট')
        ->and($shop->user->fresh()->name)->toBe('Owner');
    $shop->get('employees')->assertOk();
    $shop->assertBooksAgree();
});

test('DEL-4: a payment that waits for us holds the deletion back until it is settled', function () {
    PlatformSetting::write('transfer_numbers', ['bkash' => '01700000000', 'nagad' => null]);
    $shop = shop();
    $payment = $shop->post('billing/pay', ['plan' => 'starter', 'months' => 1, 'gateway' => 'transfer', 'channel' => 'bkash', 'sender' => '01711111111', 'transaction_id' => 'WAIT123456'])->json('data.payment.id');
    askToDelete($shop->user->phone)->assertOk();
    $this->travel(15)->days();
    $this->artisan('dokanos:daily')->assertSuccessful();
    expect($shop->user->fresh()->delete_after)->not->toBeNull()->and(DB::table('tenants')->where('id', $shop->id)->value('blocked_at'))->toBeNull();

    platformAdmin()('POST', "payments/{$payment}/review", ['received' => false, 'note' => 'Not found'])->assertOk();
    $this->artisan('dokanos:daily')->assertSuccessful();
    expect($shop->user->fresh()->name)->toBe('মুছে ফেলা অ্যাকাউন্ট');
});
