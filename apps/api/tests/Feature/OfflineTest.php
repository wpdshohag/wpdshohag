<?php

use Illuminate\Support\Str;

function offlineSale(array $product, string $quantity, array $extra = []): array
{
    return $extra + [
        'client_id' => (string) Str::uuid(), 'offline' => true, 'sold_at' => now()->subHour()->toJSON(),
        'items' => [['variant_id' => $product['id'], 'quantity' => $quantity, 'unit_price' => $product['sale_price']]],
        'payments' => [['method' => 'cash', 'amount' => number_format((float) $product['sale_price'] * $quantity, 2, '.', '')]],
    ];
}

test('OFF-1: a sale made offline keeps its own time and counts once however often it is sent', function () {
    $shop = shop();
    $rice = $shop->product();
    $body = offlineSale($rice, '2');
    $first = $shop->post('sales', $body)->assertSuccessful()->json('data');
    $shop->post('sales', $body)->assertSuccessful()->assertJsonPath('data.id', $first['id']);
    expect(strtotime($first['occurred_at']))->toBe(strtotime($body['sold_at']))->and($first['synced_at'])->not->toBeNull()->and($first['flags'])->toBe([]);
    expect($shop->get('products')->json('data.0.stock'))->toBe('8.000');
    $shop->assertBooksAgree();
});

test('OFF-2: a sale whose answer was lost is recognised when it comes back through the queue', function () {
    $shop = shop();
    $rice = $shop->product();
    $body = offlineSale($rice, '1');
    $online = array_diff_key($body, ['offline' => 0, 'sold_at' => 0]);
    $first = $shop->post('sales', $online)->assertSuccessful()->json('data');
    $shop->post('sales', $body)->assertSuccessful()->assertJsonPath('data.id', $first['id'])->assertJsonPath('data.synced_at', null);
    expect($shop->get('sales')->json('meta.total'))->toBe(1);
});

test('OFF-3: broken rules are recorded for review, never refused and never hidden', function () {
    $shop = shop();
    $rice = $shop->product();
    $body = offlineSale($rice, '12');
    $shop->call('PATCH', "products/{$rice['id']}", ['sale_price' => '110'])->assertOk();
    // The same sale online is refused.
    $shop->post('sales', array_diff_key($body, ['offline' => 0, 'sold_at' => 0]))->assertStatus(409);

    $sale = $shop->post('sales', $body)->assertSuccessful()->json('data');
    expect(array_column($sale['flags'], 'code'))->toBe(['price_changed', 'insufficient_stock'])
        ->and($sale['flags'][0])->toMatchArray(['price' => '110.00', 'sold_price' => '102.00'])
        ->and($sale['total'])->toBe('1224.00')
        ->and($shop->get('products')->json('data.0.stock'))->toBe('-2.000')
        ->and($shop->get('dashboard')->json('data.to_review'))->toBe(1);
    $shop->get('sales?status=review')->assertJsonPath('meta.total', 1);

    $cashier = $shop->as('cashier');
    $cashier->post("sales/{$sale['id']}/review")->assertForbidden();
    $shop->post("sales/{$sale['id']}/review")->assertOk()->assertJsonCount(2, 'data.flags');
    $shop->get('sales?status=review')->assertJsonPath('meta.total', 0);
    $shop->assertBooksAgree();
});

test('OFF-4: a customer first met offline is added once, by mobile number', function () {
    $shop = shop();
    $rice = $shop->product();
    $new = ['new_customer' => ['name' => 'Rina', 'phone' => '01799999999'], 'payments' => [], 'due_date' => '2030-01-01'];
    $first = $shop->post('sales', offlineSale($rice, '1', $new))->assertSuccessful()->json('data');
    $second = $shop->post('sales', offlineSale($rice, '1', $new))->assertSuccessful()->json('data');
    expect($first['customer']['id'])->toBe($second['customer']['id']);
    $shop->get('customers')->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.balance', '204.00')->assertJsonPath('data.0.due_date', '2030-01-01');
});

test('OFF-5: a wrong clock on the till cannot move a sale to another month', function () {
    $shop = shop();
    $sale = $shop->post('sales', offlineSale($shop->product(), '1', ['sold_at' => '2019-01-01T00:00:00Z']))->assertSuccessful()->json('data');
    expect($sale['flags'][0]['code'])->toBe('wrong_clock')->and(substr($sale['occurred_at'], 0, 4))->toBe(now()->format('Y'));
});

test('OFF-6: a product removed meanwhile, a cashier over the limit and a counted box are all flagged', function () {
    $shop = shop();
    $rice = $shop->product();
    $cashier = $shop->as('cashier');
    $body = offlineSale($rice, '1', ['invoice_discount' => '52', 'payments' => [['method' => 'cash', 'amount' => '50']]]);
    $shop->post('cashbook/counts', ['client_id' => (string) Str::uuid(), 'expected' => '0', 'counted' => '0'])->assertCreated();
    $shop->call('PATCH', "products/{$rice['id']}", ['is_active' => false])->assertOk();
    $id = $cashier->post('sales', $body)->assertSuccessful()->assertJsonPath('data.flags', [])->json('data.id');
    expect(array_column($shop->get("sales/{$id}")->json('data.flags'), 'code'))->toBe(['product_unavailable', 'discount_over_limit', 'cash_counted']);
    $shop->assertBooksAgree();
});
