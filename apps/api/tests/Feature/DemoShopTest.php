<?php

use App\Models\User;
use Illuminate\Support\Facades\DB;

test('the example shop has a month of trade and its books balance', function () {
    $user = User::create(['name' => 'Owner', 'phone' => '01710000999', 'password' => 'secret-pass'])->fresh();
    $this->artisan('dokanos:demo', ['phone' => '01710000999'])->assertSuccessful();

    $id = $this->actingAs($user)->getJson('/api/v1/auth/me')->json('data.shops.0.id');
    $shop = new Shop($id, $user);
    $shop->assertBooksAgree();
    $counts = $shop->inside(fn () => DB::selectOne('SELECT (SELECT count(*) FROM sales) sales, (SELECT count(*) FROM sales WHERE occurred_at > now()) future, (SELECT count(*) FROM purchases) purchases'));
    expect($counts->sales)->toBeGreaterThan(300)->and($counts->future)->toBe(0)->and($counts->purchases)->toBeGreaterThan(3);
});

test('example records are refused in production', function () {
    $this->app['env'] = 'production';
    $this->artisan('dokanos:demo', ['phone' => '01710000999'])->assertFailed();
});

test('the host check passes and keeps nothing', function () {
    $this->artisan('dokanos:check')->expectsOutputToContain('Check passed')->assertSuccessful();
    expect(User::count())->toBe(0)->and(DB::table('tenants')->count())->toBe(0);
});

test('the first account gets the example shop once', function () {
    $this->artisan('dokanos:demo', ['--oldest' => true])->expectsOutputToContain('No example shop')->assertSuccessful();
    $user = User::create(['name' => 'Owner', 'phone' => '01710000999', 'password' => 'secret-pass'])->fresh();
    $old = new Shop($this->actingAs($user)->postJson('/api/v1/shops', ['name' => 'ভাই ভাই স্টোর (নমুনা)', 'business_type' => 'grocery'])->assertCreated()->json('data.id'), $user);
    $this->artisan('dokanos:demo', ['--oldest' => true])->expectsOutputToContain('is ready')->assertSuccessful();
    $this->artisan('dokanos:demo', ['--oldest' => true])->expectsOutputToContain('No example shop')->assertSuccessful();
    expect($this->actingAs($user)->getJson('/api/v1/auth/me')->json('data.shops'))->toHaveCount(1)
        ->and($old->get('dashboard')->status())->toBe(403);

    $shop = new Shop($this->getJson('/api/v1/auth/me')->json('data.shops.0.id'), $user);
    $shop->assertBooksAgree();
});
