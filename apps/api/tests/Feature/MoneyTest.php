<?php

use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Str;

test('BAKI-4: paying more than the due needs a yes and becomes an advance', function () {
    $shop = shop();
    $karim = $shop->customer(['opening_balance' => '200']);
    $pay = fn (array $extra = []) => $shop->post("customers/{$karim['id']}/payments", $extra + ['client_id' => (string) Str::uuid(), 'amount' => '250', 'method' => 'cash']);
    $pay()->assertStatus(409)->assertJson(['code' => 'more_than_due', 'details' => ['due' => '200.00']]);
    $pay(['allow_advance' => true])->assertCreated()->assertJsonPath('data.balance', '-50.00');
    $shop->assertBooksAgree();
});

test('collecting Baki twice with one ID counts once and never changes profit', function () {
    $shop = shop();
    $karim = $shop->customer(['opening_balance' => '500']);
    $body = ['client_id' => (string) Str::uuid(), 'amount' => '100', 'method' => 'bkash'];
    $shop->post("customers/{$karim['id']}/payments", $body)->assertCreated();
    $shop->post("customers/{$karim['id']}/payments", $body)->assertCreated()->assertJsonPath('data.balance', '400.00');
    expect($shop->profit()['net_profit'])->toBe('0.00');
});

test('PUR-1 and PUR-2: a purchase moves stock, average cost and payable together', function () {
    $shop = shop();
    $rice = $shop->product();
    $oil = $shop->product(['name' => 'Oil', 'opening_stock' => '0', 'purchase_cost' => '0']);
    $trader = $shop->post('suppliers', ['name' => 'Trader', 'opening_balance' => '100'])->json('data');
    $shop->post('purchases', [
        'client_id' => (string) Str::uuid(), 'supplier_id' => $trader['id'], 'discount' => '100', 'paid' => '300',
        'items' => [['variant_id' => $rice['id'], 'quantity' => '10', 'unit_cost' => '60'], ['variant_id' => $oil['id'], 'quantity' => '2', 'unit_cost' => '200']],
    ])->assertCreated()->assertJson(['data' => ['total' => '900.00', 'due' => '600.00']]);

    // The 100 discount is shared 60:40, so rice adds 540 and oil 360.
    $stock = collect($shop->get('products')->json('data'))->keyBy('name');
    expect($stock['Rice']['average_cost'])->toBe('52.00')->and($stock['Oil']['average_cost'])->toBe('180.00')
        ->and($shop->position()['payable'])->toBe('700.00');

    $shop->post("suppliers/{$trader['id']}/payments", ['client_id' => (string) Str::uuid(), 'amount' => '700', 'method' => 'bank'])
        ->assertCreated()->assertJsonPath('data.balance', '0.00');
    expect(array_column($shop->get("suppliers/{$trader['id']}")->json('data'), 'balance'))->toBe(['0.00', '700.00', '1000.00', '100.00']);
    $shop->assertBooksAgree();
});

test('BR-5 for purchases: buying on credit needs a supplier', function () {
    $shop = shop();
    $rice = $shop->product();
    $shop->post('purchases', ['client_id' => (string) Str::uuid(), 'items' => [['variant_id' => $rice['id'], 'quantity' => '1', 'unit_cost' => '5']]])
        ->assertJsonPath('code', 'supplier_required');
});

test('EXP-1: an expense lowers net profit only, and can be cancelled', function () {
    $shop = shop();
    $shop->sell($shop->product(), '1', ['payments' => [['method' => 'cash', 'amount' => '102']]]);
    $expense = $shop->post('expenses', ['client_id' => (string) Str::uuid(), 'category' => 'transport', 'amount' => '20', 'method' => 'cash'])->assertCreated()->json('data');
    expect($shop->profit())->toMatchArray(['gross_profit' => '52.00', 'expenses' => '20.00', 'net_profit' => '32.00']);

    $shop->post("expenses/{$expense['id']}/reverse", ['reason' => 'Mistake'])->assertOk();
    expect($shop->profit())->toMatchArray(['expenses' => '0.00', 'net_profit' => '52.00']);
    $shop->assertBooksAgree();
});

test('INV-2: a stock count needs a reason and posts the loss', function () {
    $shop = shop();
    $rice = $shop->product();
    $shop->post("products/{$rice['id']}/count", ['quantity' => '8'])->assertUnprocessable();
    $shop->post("products/{$rice['id']}/count", ['quantity' => '8', 'reason' => 'Damaged'])->assertOk()->assertJsonPath('data.stock_value', '400.00');
    expect($shop->profit())->toMatchArray(['gross_profit' => '0.00', 'stock_loss' => '100.00', 'net_profit' => '-100.00']);
    $shop->post("products/{$rice['id']}/count", ['quantity' => '9', 'reason' => 'Found'])->assertOk();
    expect($shop->profit()['stock_loss'])->toBe('50.00');
    $shop->assertBooksAgree();
});

test('PROD-3: a barcode is unique within one shop only', function () {
    $shop = shop();
    $shop->product(['barcode' => '890']);
    $shop->post('products', ['name' => 'B', 'unit' => 'pc', 'sale_price' => '1', 'barcode' => '890'])->assertStatus(409)->assertJsonPath('code', 'barcode_taken');
    shop()->product(['barcode' => '890']);
});

test('PROD-1 and INV-3: only name, unit and price are needed, and low stock appears', function () {
    $shop = shop();
    $shop->post('products', ['name' => 'Soap', 'unit' => 'pc', 'sale_price' => '45'])->assertCreated();
    $shop->product(['min_stock' => '10']);
    expect($shop->get('products?filter=low')->json('data.*.name'))->toBe(['Rice'])
        ->and($shop->get('dashboard')->json('data.low_stock'))->toBe(1);
});

test('CUST-1: a repeated phone number points to the saved customer', function () {
    $shop = shop();
    $karim = $shop->customer(['phone' => '01712345678']);
    $shop->post('customers', ['name' => 'Karim 2', 'phone' => '+8801712345678'])->assertStatus(409)->assertJsonPath('details.id', $karim['id']);
});

test('random trading always leaves the books in agreement', function () {
    $this->withoutMiddleware(ThrottleRequests::class);
    mt_srand(20261222);
    $shop = shop(['opening_cash' => '1000']);
    $shop->call('PATCH', 'shop', ['allow_negative_stock' => true]);
    $products = [$shop->product(), $shop->product(['name' => 'Dal', 'sale_price' => '133.35', 'opening_stock' => '7.250', 'purchase_cost' => '99.99'])];
    $karim = $shop->customer();
    $trader = $shop->post('suppliers', ['name' => 'Trader'])->json('data');
    $sales = [];

    foreach (range(1, 80) as $_) {
        $product = $products[mt_rand(0, 1)];
        $quantity = sprintf('%d.%03d', mt_rand(0, 6), mt_rand(1, 999));
        $id = (string) Str::uuid();
        $response = match (mt_rand(0, 5)) {
            0, 1, 2 => $shop->sell($product, $quantity, ['customer_id' => $karim['id'], 'payments' => [['method' => 'cash', 'amount' => (string) mt_rand(0, 900)]]]),
            3 => $shop->post('purchases', ['client_id' => $id, 'supplier_id' => $trader['id'], 'items' => [['variant_id' => $product['id'], 'quantity' => $quantity, 'unit_cost' => mt_rand(40, 120).'.'.mt_rand(10, 99)]]]),
            4 => $shop->post("products/{$product['id']}/count", ['quantity' => $quantity, 'reason' => 'Count']),
            5 => $sales ? $shop->post('sales/'.array_pop($sales).'/reverse', ['reason' => 'Test']) : $shop->get('dashboard'),
        };
        expect($response->status())->toBeLessThan(300, $response->content());
        if (str_starts_with((string) $response->json('data.number'), 'S-') && $response->status() === 201) {
            $sales[] = $response->json('data.id');
        }
    }
    $shop->assertBooksAgree();
});
