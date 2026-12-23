<?php

use Illuminate\Support\Str;

function day(int $days): string
{
    return now('Asia/Dhaka')->addDays($days)->toDateString();
}

function buy(Shop $shop, array $items, array $data = [])
{
    return $shop->post('purchases', $data + ['client_id' => (string) Str::uuid(), 'items' => $items]);
}

function paid(): array
{
    return ['payments' => [['method' => 'cash', 'amount' => '1000']]];
}

/** @return array<string, float> quantity by date */
function lots(Shop $shop, array $product): array
{
    return collect($shop->get("products/{$product['id']}/lots")->assertOk()->json('data'))->mapWithKeys(fn ($l) => [$l['expires_on'] => (float) $l['quantity']])->all();
}

beforeEach(function () {
    $this->shop = shop();
    $this->supplier = $this->shop->post('suppliers', ['name' => 'Square'])->assertCreated()->json('data');
    $this->napa = $this->shop->product(['name' => 'Napa', 'unit' => 'pc', 'sale_price' => '12', 'purchase_cost' => '8', 'opening_stock' => '5', 'tracks_expiry' => true]);
    buy($this->shop, [
        ['variant_id' => $this->napa['id'], 'quantity' => '10', 'unit_cost' => '8', 'expires_on' => day(200), 'batch_no' => 'B2'],
        ['variant_id' => $this->napa['id'], 'quantity' => '6', 'unit_cost' => '8', 'expires_on' => day(20), 'batch_no' => 'B1'],
    ], ['supplier_id' => $this->supplier['id']])->assertCreated()->assertJsonPath('data.items.1.expires_on', day(20));
});

it('sells the goods that expire first and puts returns back where they came from', function () {
    $sale = $this->shop->sell($this->napa, '8', paid())->assertCreated()->json('data');
    expect(lots($this->shop, $this->napa))->toBe([day(200) => 8.0]);

    $this->shop->post("sales/{$sale['id']}/returns", [
        'client_id' => (string) Str::uuid(), 'items' => [['sale_item_id' => $sale['items'][0]['id'], 'quantity' => '3']],
        'settle' => 'refund', 'method' => 'cash', 'reason' => 'Extra', 'restock' => true,
    ])->assertCreated();
    expect(array_sum(lots($this->shop, $this->napa)))->toBe(11.0);
    $this->shop->assertBooksAgree();
});

it('restores the lots when a sale is cancelled', function () {
    $before = lots($this->shop, $this->napa);
    $sale = $this->shop->sell($this->napa, '8', paid())->json('data');
    $this->shop->post("sales/{$sale['id']}/reverse", ['reason' => 'Mistake'])->assertOk();
    expect(lots($this->shop, $this->napa))->toBe($before);
    $this->shop->assertBooksAgree();
});

it('lists what expires soon and counts it on the dashboard', function () {
    $this->shop->get('lots?days=30')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.batch_no', 'B1')->assertJsonPath('data.0.name', 'Napa');
    expect($this->shop->get('dashboard')->json('data.expiring'))->toBe(1);
});

it('refuses to sell expired goods, but records an offline sale of them with a flag', function () {
    $old = $this->shop->product(['name' => 'Milk', 'unit' => 'pc', 'sale_price' => '90', 'purchase_cost' => '70', 'opening_stock' => '4', 'expires_on' => day(-1)]);
    $this->shop->sell($old, '1', paid())->assertConflict()->assertJsonPath('code', 'only_expired_left');
    $this->shop->sell($old, '1', paid() + ['offline' => true, 'sold_at' => now()->toJSON()])->assertCreated()->assertJsonPath('data.flags.0.code', 'only_expired_left');

    $lot = $this->shop->get("products/{$old['id']}/lots")->json('data.0');
    $this->shop->post("lots/{$lot['id']}/discard", ['quantity' => '4', 'reason' => 'Expired'])->assertConflict()->assertJsonPath('code', 'lot_too_small');
    $this->shop->post("lots/{$lot['id']}/discard", ['quantity' => '3', 'reason' => 'Expired'])->assertOk();
    expect((float) $this->shop->get('products?search=Milk')->json('data.0.stock'))->toBe(0.0);
    $this->shop->assertBooksAgree();
});

it('dates goods already on the shelf, never more than there are', function () {
    $this->shop->post("products/{$this->napa['id']}/lots", ['quantity' => '6', 'expires_on' => day(90)])->assertConflict()->assertJsonPath('code', 'more_than_undated');
    $lot = $this->shop->post("products/{$this->napa['id']}/lots", ['quantity' => '5', 'expires_on' => day(90)])->assertCreated()->json('data');
    expect(lots($this->shop, $this->napa))->toHaveCount(3);
    $this->shop->post("lots/{$lot['id']}/undate")->assertOk();
    expect(lots($this->shop, $this->napa))->toHaveCount(2)
        ->and((float) $this->shop->get('products')->json('data.0.stock'))->toBe(21.0);
    $this->shop->as('cashier')->post("lots/{$lot['id']}/undate")->assertForbidden();
});

it('shrinks the lots when a count finds less', function () {
    $this->shop->post("products/{$this->napa['id']}/count", ['quantity' => '4', 'reason' => 'Count'])->assertOk();
    expect(lots($this->shop, $this->napa))->toBe([day(200) => 4.0]);
    $this->shop->assertBooksAgree();
});
