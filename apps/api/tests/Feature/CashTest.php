<?php

use Illuminate\Support\Str;

test('CASH-1: owner money and transfers move the box but never profit', function () {
    $shop = shop();
    $move = fn (array $data) => $shop->post('cashbook/moves', $data + ['client_id' => (string) Str::uuid(), 'method' => 'cash']);
    $move(['kind' => 'owner_in', 'amount' => '1000'])->assertCreated();
    $move(['kind' => 'owner_out', 'amount' => '200'])->assertCreated();
    $move(['kind' => 'transfer', 'amount' => '300', 'to_method' => 'bkash'])->assertCreated();
    $move(['kind' => 'transfer', 'amount' => '300', 'to_method' => 'cash'])->assertUnprocessable();
    $move(['kind' => 'transfer', 'amount' => '300'])->assertUnprocessable();

    $shop->get('cashbook')->assertOk()->assertJson(['data' => ['opening' => '0.00', 'received' => '1000.00', 'paid' => '500.00', 'closing' => '500.00', 'balance' => '500.00']])->assertJsonCount(3, 'data.rows');
    $shop->get('cashbook?method=bkash')->assertOk()->assertJsonPath('data.closing', '300.00');
    expect($shop->profit()['net_profit'])->toBe('0.00');
    $shop->assertBooksAgree();
});

test('CASH-2: counting the box records the difference as a loss, once', function () {
    $shop = shop();
    $shop->post('cashbook/moves', ['client_id' => (string) Str::uuid(), 'kind' => 'owner_in', 'amount' => '500', 'method' => 'cash'])->assertCreated();
    $body = ['client_id' => (string) Str::uuid(), 'expected' => '500', 'counted' => '480', 'note' => 'Short'];
    $shop->post('cashbook/counts', ['expected' => '450'] + $body)->assertStatus(409)->assertJson(['code' => 'cash_changed', 'details' => ['balance' => '500.00']]);
    $shop->post('cashbook/counts', $body)->assertCreated()->assertJsonPath('data.difference', '-20.00');
    $shop->post('cashbook/counts', $body)->assertOk();
    expect($shop->profit())->toMatchArray(['cash_difference' => '20.00', 'net_profit' => '-20.00'])->and($shop->position()['money']['cash'])->toBe('480.00');
    $shop->get('cashbook')->assertJsonCount(1, 'data.counts');
    $shop->assertBooksAgree();
    $shop->as('cashier')->get('cashbook')->assertForbidden();
});

test('CASH-3: yesterday\'s closing money is today\'s opening money', function () {
    $shop = shop();
    $this->travel(-1)->days();
    $shop->post('cashbook/moves', ['client_id' => (string) Str::uuid(), 'kind' => 'owner_in', 'amount' => '70', 'method' => 'cash'])->assertCreated();
    $this->travelBack();
    $shop->get('cashbook')->assertJson(['data' => ['opening' => '70.00', 'received' => '0.00', 'closing' => '70.00']]);
});

test('BAKI-7: a promised date shows who should pay today, and is cleared when the due is paid', function () {
    $shop = shop();
    $today = now('Asia/Dhaka')->toDateString();
    $karim = $shop->customer(['opening_balance' => '300', 'due_date' => $today, 'phone' => '01712345678']);
    $shop->customer(['name' => 'Later', 'opening_balance' => '50', 'due_date' => now('Asia/Dhaka')->addDays(3)->toDateString()]);
    expect($shop->get('dashboard')->json('data.promised_today'))->toBe(1);
    $shop->get('customers?filter=promised')->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.due_date', $today);

    $shop->post("customers/{$karim['id']}/reminders", ['channel' => 'whatsapp'])->assertCreated();
    expect($shop->get('customers?filter=promised')->json('data.0.last_reminded_at'))->not->toBeNull();
    $pay = fn ($amount, $extra = []) => $shop->post("customers/{$karim['id']}/payments", $extra + ['client_id' => (string) Str::uuid(), 'amount' => $amount, 'method' => 'cash'])->assertCreated();
    $pay('100', ['due_date' => '2030-01-01']);
    expect($shop->get('customers?search=Karim')->json('data.0.due_date'))->toBe('2030-01-01');
    $pay('200');
    expect($shop->get('customers?search=Karim')->json('data.0.due_date'))->toBeNull();
});
