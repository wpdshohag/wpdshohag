<?php

use Illuminate\Support\Str;

function creditSale(Shop $shop, array $product, string $quantity = '2', string $phone = '01712345678'): array
{
    $customer = $shop->customer(['phone' => $phone]);

    return $shop->sell($product, $quantity, ['customer_id' => $customer['id']])->assertCreated()->json('data') + ['customer_id' => $customer['id']];
}

function parcel(Shop $shop, array $sale, array $more = [])
{
    return $shop->post("sales/{$sale['id']}/delivery", $more + ['courier' => 'Steadfast', 'recipient' => 'Karim', 'phone' => '01712345678', 'address' => 'Mirpur 10', 'cod_amount' => $sale['due']]);
}

test('COD-1 the debt moves from the customer to the courier and then into the account', function () {
    $shop = shop();
    $rice = $shop->product();
    $sale = creditSale($shop, $rice);
    parcel($shop, $sale, ['cod_amount' => '205'])->assertConflict()->assertJsonPath('code', 'more_than_due');
    $id = parcel($shop, $sale)->assertCreated()->json('data.id');
    parcel($shop, $sale)->assertConflict()->assertJsonPath('code', 'delivery_exists');
    $move = fn (string $to, array $more = []) => $shop->post("deliveries/{$id}/move", ['to' => $to] + $more);

    $move('sent')->assertOk()->assertJsonPath('data.status', 'sent');
    expect($shop->position())->receivable->toBe('204.00')->with_couriers->toBe('0.00');
    $move('delivered')->assertOk();
    expect($shop->position())->receivable->toBe('0.00')->with_couriers->toBe('204.00');
    $move('undelivered')->assertOk();
    expect($shop->position())->receivable->toBe('204.00')->with_couriers->toBe('0.00');
    $move('delivered')->assertOk();
    $move('returned', ['reason' => 'x'])->assertConflict()->assertJsonPath('code', 'delivery_status');
    $shop->get('deliveries')->assertJsonPath('meta.couriers.0.amount', '204.00')->assertJsonPath('meta.counts.delivered', 1);

    $body = ['client_id' => (string) Str::uuid(), 'deliveries' => [$id], 'charge' => '60', 'method' => 'bkash'];
    $shop->post('settlements', ['charge' => '300'] + $body)->assertUnprocessable()->assertJsonPath('code', 'charge_too_large');
    $settlement = $shop->post('settlements', $body)->assertCreated()->assertJsonPath('data.received', '144.00')->json('data');
    $shop->post('settlements', $body)->assertOk()->assertJsonPath('data.id', $settlement['id']);
    expect($shop->position())->with_couriers->toBe('0.00')->money->bkash->toBe('144.00');
    // The charge is a cost of the shop.
    expect($shop->profit())->gross_profit->toBe('104.00')->expenses->toBe('60.00')->net_profit->toBe('44.00');

    $shop->post("settlements/{$settlement['id']}/reverse", ['reason' => 'Wrong amount'])->assertOk()->assertJsonPath('data.status', 'reversed');
    expect($shop->position())->with_couriers->toBe('204.00')->money->bkash->toBe('0.00');
    expect($shop->profit()['expenses'])->toBe('0.00');
    $shop->post("settlements/{$settlement['id']}/reverse", ['reason' => 'x'])->assertConflict();
    $shop->post('settlements', ['client_id' => (string) Str::uuid(), 'charge' => '0'] + $body)->assertCreated();
    $shop->assertBooksAgree();
});

test('COD-2 a parcel that comes back cancels the sale and puts the goods in stock', function () {
    $shop = shop();
    $rice = $shop->product();
    $sale = creditSale($shop, $rice);
    $id = parcel($shop, $sale)->json('data.id');
    $shop->as('cashier')->post("deliveries/{$id}/move", ['to' => 'returned', 'reason' => 'Refused'])->assertForbidden();
    $shop->post("deliveries/{$id}/move", ['to' => 'returned'])->assertUnprocessable();
    $shop->post("deliveries/{$id}/move", ['to' => 'returned', 'reason' => 'Refused'])->assertOk()->assertJsonPath('data.status', 'returned');
    $shop->get("sales/{$sale['id']}")->assertJsonPath('data.status', 'reversed')->assertJsonPath('data.delivery', null);
    expect($shop->get("products/{$rice['id']}")->json('data.stock'))->toBe('10.000')->and($shop->position()['receivable'])->toBe('0.00');

    // Cancelling the sale by hand cancels its parcel too.
    $second = creditSale($shop, $rice, '1', '01812345678');
    $other = parcel($shop, $second)->json('data.id');
    $shop->post("sales/{$second['id']}/reverse", ['reason' => 'x'])->assertOk();
    $shop->get('deliveries?status=cancelled')->assertJsonPath('data.0.id', $other);
    parcel($shop, $second)->assertConflict()->assertJsonPath('code', 'already_reversed');
    $shop->assertBooksAgree();
});

test('COD-3 a parcel paid in advance is finished on delivery, and a customer who paid the shop meanwhile is not charged twice', function () {
    $shop = shop();
    $rice = $shop->product();
    $paid = $shop->sell($rice, '1', ['payments' => [['method' => 'bkash', 'amount' => '102']]])->json('data');
    $id = parcel($shop, $paid, ['cod_amount' => '0'])->assertCreated()->json('data.id');
    $shop->post("deliveries/{$id}/move", ['to' => 'delivered'])->assertOk()->assertJsonPath('data.status', 'settled');

    $sale = creditSale($shop, $rice, '1');
    $second = parcel($shop, $sale)->json('data.id');
    $shop->post("customers/{$sale['customer_id']}/payments", ['client_id' => (string) Str::uuid(), 'amount' => '100', 'method' => 'cash'])->assertCreated();
    $shop->post("deliveries/{$second}/move", ['to' => 'delivered'])->assertConflict()->assertJsonPath('code', 'more_than_due')->assertJsonPath('details.due', '2.00');
    $shop->call('PATCH', "deliveries/{$second}", ['cod_amount' => '2', 'tracking' => 'ST-1'])->assertOk()->assertJsonPath('data.tracking', 'ST-1');
    $shop->post("deliveries/{$second}/move", ['to' => 'delivered'])->assertOk();
    $shop->as('cashier')->post('settlements', ['client_id' => (string) Str::uuid(), 'deliveries' => [$second], 'charge' => '0', 'method' => 'cash'])->assertForbidden();
    $shop->assertBooksAgree();
});
