<?php

use Illuminate\Support\Str;

function quote(Shop $shop, array $product, string $quantity, array $more = [])
{
    return $shop->post('quotes', $more + ['client_id' => (string) Str::uuid(), 'customer_name' => 'Karim', 'valid_until' => now('Asia/Dhaka')->addDays(7)->toDateString(),
        'items' => [['variant_id' => $product['id'], 'quantity' => $quantity, 'unit_price' => $product['sale_price']]]]);
}

test('QUOTE-1 a quotation moves nothing, and its sale keeps the promised price and discount', function () {
    $shop = shop();
    $rice = $shop->product();
    $quote = quote($shop, $rice, '4', ['discount' => '48'])->assertCreated()->assertJsonPath('data.total', '360.00')->assertJsonPath('data.number', 'Q-00001')->json('data');
    expect($shop->get("products/{$rice['id']}")->json('data.stock'))->toBe('10.000')->and($shop->profit()['sales'])->toBe('0.00');

    $shop->call('PATCH', "products/{$rice['id']}", ['sale_price' => '120'])->assertOk();
    $cashier = $shop->as('cashier');
    $pay = fn (string $amount) => ['invoice_discount' => '48', 'payments' => [['method' => 'cash', 'amount' => $amount]]];
    $cashier->sell($rice, '4', $pay('360'))->assertConflict()->assertJsonPath('code', 'price_changed');
    // More than was offered goes at today's price, and less does not carry the whole discount.
    $cashier->sell($rice, '5', ['quote_id' => $quote['id']] + $pay('462'))->assertConflict()->assertJsonPath('code', 'price_changed');
    $cashier->sell($rice, '2', ['quote_id' => $quote['id']] + $pay('156'))->assertForbidden()->assertJsonPath('code', 'discount_over_limit');
    $sale = $cashier->sell($rice, '4', ['quote_id' => $quote['id']] + $pay('360'))->assertCreated()->assertJsonPath('data.total', '360.00')->json('data');

    $shop->get("quotes/{$quote['id']}")->assertJsonPath('data.status', 'sold')->assertJsonPath('data.sale_id', $sale['id']);
    $shop->sell($rice, '1', ['quote_id' => $quote['id']] + $pay('60'))->assertConflict()->assertJsonPath('code', 'quote_closed');
    $shop->call('PATCH', "quotes/{$quote['id']}", ['status' => 'cancelled'])->assertConflict();

    // A cancelled sale gives the offer back.
    $shop->post("sales/{$sale['id']}/reverse", ['reason' => 'x'])->assertOk();
    $shop->get("quotes/{$quote['id']}")->assertJsonPath('data.status', 'open')->assertJsonPath('data.sale_id', null);
    $shop->assertBooksAgree();
});

test('QUOTE-2 an old quotation needs more time before it is sold', function () {
    $shop = shop();
    $rice = $shop->product();
    $quote = quote($shop, $rice, '1')->json('data');
    $this->travel(9)->days();
    $body = ['quote_id' => $quote['id'], 'payments' => [['method' => 'cash', 'amount' => '102']]];
    $shop->get('quotes?status=expired')->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.status', 'expired');
    $shop->sell($rice, '1', $body)->assertConflict()->assertJsonPath('code', 'quote_expired');

    // Sold without internet it is kept, and the owner sees it.
    $shop->sell($rice, '1', $body + ['offline' => true, 'sold_at' => now()->toJSON()])->assertCreated()->assertJsonPath('data.flags.0.code', 'quote_expired');

    $second = quote($shop, $rice, '1')->json('data');
    $this->travel(9)->days();
    $shop->call('PATCH', "quotes/{$second['id']}", ['valid_until' => now('Asia/Dhaka')->toDateString()])->assertOk()->assertJsonPath('data.status', 'open');
    $shop->sell($rice, '1', ['quote_id' => $second['id']] + $body)->assertCreated();
});

test('QUOTE-3 a cashier has a discount limit and sees only their own quotations', function () {
    $shop = shop();
    $rice = $shop->product();
    $cashier = $shop->as('cashier');
    quote($cashier, $rice, '1', ['discount' => '20'])->assertForbidden()->assertJsonPath('code', 'discount_over_limit');
    quote($cashier, $rice, '1', ['discount' => '103'])->assertJsonPath('code', 'discount_too_large');
    $owners = quote($shop, $rice, '1')->json('data');
    $cashier->get("quotes/{$owners['id']}")->assertNotFound();
    $cashier->get('quotes')->assertJsonPath('meta.total', 0);
    quote($cashier, $rice, '1')->assertCreated();
    $shop->get('quotes?search=karim')->assertJsonPath('meta.total', 2);
    // Only someone who may give any discount can offer another price, and it holds at the till for everyone.
    $special = ['id' => $rice['id'], 'sale_price' => '92'];
    quote($cashier, $special, '1')->assertConflict()->assertJsonPath('code', 'price_changed');
    $offer = quote($shop, $special, '2')->assertCreated()->json('data');
    $cashier->sell($special, '2', ['quote_id' => $offer['id'], 'payments' => [['method' => 'cash', 'amount' => '184']]])->assertCreated()->assertJsonPath('data.total', '184.00');
});
