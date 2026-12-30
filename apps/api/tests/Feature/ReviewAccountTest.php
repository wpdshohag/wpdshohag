<?php

use Illuminate\Support\Facades\DB;

test('PLAY-1: Google gets an account with an example shop, and its password outlives a deletion', function () {
    $file = tempnam(sys_get_temp_dir(), 'review');
    unlink($file);
    $login = fn () => test()->postJson('/api/v1/auth/login', ['phone' => '01200000001', 'password' => trim(explode('password: ', file_get_contents($file))[1]), 'device' => 'Pixel']);

    $this->artisan('dokanos:review-account', ['file' => $file])->assertSuccessful();
    $written = file_get_contents($file);
    expect(fileperms($file) & 0777)->toBe(0600);
    $login()->assertOk()->assertJsonCount(1, 'data.shops');
    $this->artisan('dokanos:review-account', ['file' => $file])->assertSuccessful();
    expect(DB::table('tenants')->count())->toBe(1);

    // No code can be asked for a number that no operator gives out, so nobody can take the account over.
    $this->postJson('/api/v1/auth/otp', ['phone' => '01200000001', 'purpose' => 'reset'])->assertStatus(422);

    askToDelete('01200000001', trim(explode('password: ', $written)[1]))->assertOk();
    $this->travel(15)->days();
    $this->artisan('dokanos:daily')->assertSuccessful();
    app('auth')->forgetGuards();
    $login()->assertStatus(422);
    $this->artisan('dokanos:review-account', ['file' => $file])->assertSuccessful();
    expect(file_get_contents($file))->toBe($written);
    $login()->assertOk()->assertJsonCount(1, 'data.shops');
    unlink($file);
});
