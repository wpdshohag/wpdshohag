<?php

use Illuminate\Support\Str;

test('VAT-1: VAT is taken out of the price and never counted as income', function () {
    $shop = shop();
    $shop->call('PATCH', 'shop', ['vat_rate' => '15', 'vat_number' => '000123456-0101'])->assertOk()->assertJsonPath('data.vat_rate', '15.00');
    $taxed = $shop->product(['sale_price' => '115', 'purchase_cost' => '50']);
    $exempt = $shop->product(['name' => 'Milk', 'sale_price' => '100', 'purchase_cost' => '80', 'vat_rate' => '0']);
    $sale = $shop->post('sales', ['client_id' => (string) Str::uuid(), 'payments' => [['method' => 'cash', 'amount' => '330']],
        'items' => [['variant_id' => $taxed['id'], 'quantity' => '2', 'unit_price' => '115'], ['variant_id' => $exempt['id'], 'quantity' => '1', 'unit_price' => '100']]])
        ->assertCreated()->assertJsonPath('data.total', '330.00')->assertJsonPath('data.vat', '30.00')->json('data');

    expect($shop->profit())->toMatchArray(['net_sales' => '300.00', 'gross_profit' => '120.00'])
        ->and($shop->position()['vat_owed'])->toBe('30.00');

    // Half of the taxed goods come back.
    $shop->post("sales/{$sale['id']}/returns", ['client_id' => (string) Str::uuid(), 'settle' => 'refund', 'method' => 'cash', 'restock' => true, 'reason' => 'x',
        'items' => [['sale_item_id' => $sale['items'][0]['id'], 'quantity' => '1']]])->assertCreated();
    expect($shop->position()['vat_owed'])->toBe('15.00')->and($shop->profit()['net_sales'])->toBe('200.00');

    $shop->post('cashbook/moves', ['client_id' => (string) Str::uuid(), 'kind' => 'vat_paid', 'amount' => '15', 'method' => 'cash'])->assertCreated();
    $today = now('Asia/Dhaka')->toDateString();
    $shop->get("reports/vat?from={$today}&to={$today}")->assertOk()->assertJsonPath('data.owed', '0.00')
        ->assertJsonPath('data.months.0', ['month' => substr($today, 0, 7), 'collected' => '30.00', 'returned' => '15.00', 'credited' => '0.00', 'paid' => '15.00']);
    expect($shop->profit()['net_profit'])->toBe('70.00');
    $shop->assertBooksAgree();
});

test('VAT-2: the bill discount lowers the VAT, and cancelling takes all of it back', function () {
    $shop = shop();
    $shop->call('PATCH', 'shop', ['vat_rate' => '5'])->assertOk();
    $product = $shop->product(['sale_price' => '105']);
    $sale = $shop->sell($product, '2', ['invoice_discount' => '105', 'payments' => [['method' => 'cash', 'amount' => '105']]])->assertCreated()->assertJsonPath('data.vat', '5.00')->json('data');
    $shop->post("sales/{$sale['id']}/reverse", ['reason' => 'x'])->assertOk();
    expect($shop->position()['vat_owed'])->toBe('0.00');
    $shop->assertBooksAgree();
});

test('VAT-3: a shop without VAT sees none', function () {
    $shop = shop();
    $shop->sell($shop->product(), '1', ['payments' => [['method' => 'cash', 'amount' => '102']]])->assertCreated()->assertJsonPath('data.vat', '0.00');
    expect($shop->profit()['net_sales'])->toBe('102.00')->and($shop->position()['vat_owed'])->toBe('0.00');
});
