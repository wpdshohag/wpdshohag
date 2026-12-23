<?php

use Illuminate\Support\Str;

function returnBody(array $sale, string $quantity, array $extra = []): array
{
    return $extra + [
        'client_id' => (string) Str::uuid(), 'items' => [['sale_item_id' => $sale['items'][0]['id'], 'quantity' => $quantity]],
        'settle' => 'due_first', 'method' => 'cash', 'restock' => true, 'reason' => 'Did not like it',
    ];
}

test('RET-1: part of a sale comes back with its share of the discount, stock and cost', function () {
    $shop = shop();
    $rice = $shop->product();
    $sale = $shop->sell($rice, '3', ['invoice_discount' => '6', 'payments' => [['method' => 'cash', 'amount' => '300']]])->assertCreated()->json('data');

    $body = returnBody($sale, '1');
    $shop->post("sales/{$sale['id']}/returns/quote", $body)->assertOk()->assertJson(['data' => ['total' => '100.00', 'credited' => '0.00', 'refunded' => '100.00']]);
    $shop->post("sales/{$sale['id']}/returns", $body)->assertCreated()->assertJsonPath('data.items.0.returned', '1.000')->assertJsonPath('data.returns.0.total', '100.00');
    // The same request again is the same return.
    $shop->post("sales/{$sale['id']}/returns", $body)->assertCreated()->assertJsonCount(1, 'data.returns');

    expect($shop->profit())->toMatchArray(['sales' => '306.00', 'discounts' => '6.00', 'returns' => '100.00', 'net_sales' => '200.00', 'cost_of_goods' => '100.00', 'gross_profit' => '100.00'])
        ->and($shop->get('products')->json('data.0.stock'))->toBe('8.000')
        ->and($shop->position()['money']['cash'])->toBe('200.00');

    $shop->post("sales/{$sale['id']}/returns", returnBody($sale, '3'))->assertStatus(409)->assertJsonPath('code', 'return_too_many')->assertJsonPath('details.available', '2.000');
    $shop->post("sales/{$sale['id']}/reverse", ['reason' => 'x'])->assertStatus(409)->assertJsonPath('code', 'has_returns');
    $shop->assertBooksAgree();
});

test('RET-2: a return lowers what the customer owes before money is given back', function () {
    $shop = shop();
    $rice = $shop->product();
    $karim = $shop->customer();
    $sale = $shop->sell($rice, '2', ['customer_id' => $karim['id'], 'payments' => [['method' => 'cash', 'amount' => '134']]])->assertCreated()->json('data');
    $shop->post("sales/{$sale['id']}/returns", returnBody($sale, '1'))->assertCreated()
        ->assertJsonPath('data.returns.0.credited', '70.00')->assertJsonPath('data.returns.0.refunded', '32.00');
    $ledger = $shop->get("customers/{$karim['id']}")->assertOk();
    expect($ledger->json('data.0.balance'))->toBe('0.00')->and($ledger->json('data.0.document.id'))->toBe($sale['id']);
    $shop->assertBooksAgree();
});

test('RET-3: damaged goods do not go back on the shelf and are counted as a loss', function () {
    $shop = shop();
    $sale = $shop->sell($shop->product(), '1', ['payments' => [['method' => 'cash', 'amount' => '102']]])->json('data');
    $shop->post("sales/{$sale['id']}/returns", returnBody($sale, '1', ['restock' => false]))->assertCreated();
    expect($shop->profit())->toMatchArray(['net_sales' => '0.00', 'gross_profit' => '0.00', 'stock_loss' => '50.00', 'net_profit' => '-50.00'])
        ->and($shop->get('products')->json('data.0.stock'))->toBe('9.000')
        ->and($shop->get('dashboard')->assertOk()->json('data.top_products') ?? [])->toBe([]);
    $shop->assertBooksAgree();
});

test('RET-4: small returns of an uneven price add up to exactly what was paid', function () {
    $shop = shop();
    $soap = $shop->product(['name' => 'Soap', 'unit' => 'pc', 'sale_price' => '33.33']);
    $sale = $shop->sell($soap, '3', ['invoice_discount' => '0.01', 'payments' => [['method' => 'cash', 'amount' => '99.98']]])->assertCreated()->json('data');
    foreach ([1, 2, 3] as $i) {
        $shop->post("sales/{$sale['id']}/returns", returnBody($sale, '1'))->assertCreated();
    }
    expect($shop->profit())->toMatchArray(['net_sales' => '0.00', 'cost_of_goods' => '0.00'])->and($shop->position()['money']['cash'])->toBe('0.00');
    $shop->assertBooksAgree();
});

test('RET-5: a cashier cannot take goods back', function () {
    $shop = shop();
    $sale = $shop->sell($shop->product(), '1', ['payments' => [['method' => 'cash', 'amount' => '102']]])->json('data');
    $shop->as('cashier')->post("sales/{$sale['id']}/returns", returnBody($sale, '1'))->assertForbidden();
});

test('POS-9: an amount can be sold without a product, and the report says its cost is unknown', function () {
    $shop = shop();
    $sale = $shop->post('sales', ['client_id' => (string) Str::uuid(), 'items' => [['name' => 'Tea', 'quantity' => '2', 'unit_price' => '10']], 'payments' => [['method' => 'cash', 'amount' => '20']]])
        ->assertCreated()->assertJsonPath('data.items.0.name', 'Tea')->json('data');
    expect($shop->profit())->toMatchArray(['net_sales' => '20.00', 'uncosted_sales' => '20.00']);
    $shop->get('dashboard')->assertOk();
    $shop->post("sales/{$sale['id']}/returns", returnBody($sale, '1'))->assertCreated();
    expect($shop->profit())->toMatchArray(['net_sales' => '10.00', 'uncosted_sales' => '10.00']);

    $other = $shop->post('sales', ['client_id' => (string) Str::uuid(), 'items' => [['name' => 'Tea', 'quantity' => '1', 'unit_price' => '10']], 'payments' => [['method' => 'cash', 'amount' => '10']]])->json('data');
    $shop->post("sales/{$other['id']}/reverse", ['reason' => 'Wrong'])->assertOk();
    $shop->post('sales', ['client_id' => (string) Str::uuid(), 'items' => [['quantity' => '1', 'unit_price' => '10']], 'payments' => []])->assertUnprocessable();
    $shop->assertBooksAgree();
});
