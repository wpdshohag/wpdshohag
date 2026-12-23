<?php

function shirt(Shop $shop): array
{
    return $shop->product(['name' => 'Shirt', 'unit' => 'pc', 'sale_price' => '500', 'purchase_cost' => '300', 'variants' => [
        ['label' => 'M', 'opening_stock' => '4', 'barcode' => '111'],
        ['label' => 'XL', 'opening_stock' => '2', 'sale_price' => '550'],
    ]]);
}

it('keeps a price, barcode and stock for each size', function () {
    $shop = shop();
    $first = shirt($shop);

    $rows = collect($shop->get('products')->assertOk()->json('data'));
    expect($rows)->toHaveCount(2)
        ->and($rows->pluck('product_id')->unique()->values()->all())->toBe([$first['product_id']])
        ->and($rows->pluck('label')->all())->toBe(['M', 'XL'])
        ->and($rows->pluck('name')->all())->toBe(['Shirt M', 'Shirt XL'])
        ->and($rows->pluck('base_name')->unique()->all())->toBe(['Shirt'])
        ->and($rows->pluck('sale_price')->all())->toBe(['500.00', '550.00'])
        ->and($rows->pluck('barcode')->all())->toBe(['111', null]);

    $shop->sell($rows[1], '1', ['payments' => [['method' => 'cash', 'amount' => '550']]])->assertCreated()->assertJsonPath('data.total', '550.00')->assertJsonPath('data.items.0.name', 'Shirt XL');
    $after = collect($shop->get('products')->json('data'));
    expect($after->pluck('stock')->map(fn ($s) => (float) $s)->all())->toBe([4.0, 1.0]);
    expect($shop->get('products?search=shirt xl')->json('data'))->toHaveCount(1);
    $shop->assertBooksAgree();
});

it('adds a size later, renames it, and refuses the same size twice', function () {
    $shop = shop();
    $first = shirt($shop);

    $shop->post("products/{$first['id']}/variants", ['label' => 'L', 'sale_price' => '500', 'opening_stock' => '1', 'purchase_cost' => '300'])
        ->assertCreated()->assertJsonPath('data.name', 'Shirt L')->assertJsonPath('data.product_id', $first['product_id']);
    $shop->post("products/{$first['id']}/variants", ['label' => 'l', 'sale_price' => '500'])->assertConflict()->assertJsonPath('code', 'variant_exists');
    $shop->call('PATCH', "products/{$first['id']}", ['label' => 'Medium'])->assertOk()->assertJsonPath('data.name', 'Shirt Medium');
    $shop->call('PATCH', "products/{$first['id']}", ['label' => 'XL'])->assertConflict()->assertJsonPath('code', 'variant_exists');
    $shop->as('cashier')->post("products/{$first['id']}/variants", ['label' => 'S', 'sale_price' => '500'])->assertForbidden();
    $shop->assertBooksAgree();
});

it('saves nothing when one of the sizes cannot be saved', function () {
    $shop = shop();
    $shop->post('products', ['name' => 'Cap', 'unit' => 'pc', 'sale_price' => '100', 'variants' => [['label' => 'Red'], ['label' => 'red']]])->assertConflict();
    expect($shop->get('products')->json('data'))->toBe([]);
});

it('gives a valid barcode once', function () {
    $shop = shop();
    $a = $shop->product();
    $b = $shop->product(['name' => 'Dal']);
    $code = $shop->post("products/{$a['id']}/barcode")->assertOk()->json('data.barcode');
    $other = $shop->post("products/{$b['id']}/barcode")->json('data.barcode');

    $digits = str_split($code);
    $sum = array_sum(array_map(fn ($d, $i) => $d * ($i % 2 ? 3 : 1), $digits, array_keys($digits)));
    expect($code)->toMatch('/^20\d{11}$/')->and($sum % 10)->toBe(0)->and($other)->not->toBe($code);
    $shop->post("products/{$a['id']}/barcode")->assertJsonPath('data.barcode', $code);
});
