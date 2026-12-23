<?php

test('DATA-1: rows from a spreadsheet are checked first, then added once', function () {
    $shop = shop();
    $rows = [
        ['name' => 'Rice', 'unit' => 'kg', 'sale_price' => '70', 'opening_stock' => '10', 'purchase_cost' => '60', 'barcode' => '111'],
        ['name' => 'rice', 'unit' => 'kg', 'sale_price' => '71'],
        ['name' => 'Oil', 'unit' => 'pc', 'sale_price' => 'abc', 'unknown' => 'x'],
        ['name' => 'Salt', 'unit' => 'pc', 'sale_price' => '40'],
    ];
    $send = fn (bool $check) => array_column($shop->post('import', ['kind' => 'products', 'check' => $check, 'rows' => $rows])->assertOk()->json('data'), 'status');
    expect($send(true))->toBe(['ready', 'exists', 'error', 'ready'])->and($shop->get('products')->json('meta.total'))->toBe(0)
        ->and($send(false))->toBe(['added', 'exists', 'error', 'added'])
        ->and($send(false))->toBe(['exists', 'exists', 'error', 'exists'])
        ->and($shop->position()['stock_value'])->toBe('600.00');
    $shop->assertBooksAgree();
});

test('DATA-2: customers come in with what they already owe', function () {
    $shop = shop();
    $rows = [['name' => 'Karim', 'phone' => '+8801712345678', 'opening_balance' => '500'], ['name' => 'Karim 2', 'phone' => '01712345678']];
    expect(array_column($shop->post('import', ['kind' => 'customers', 'check' => false, 'rows' => $rows])->json('data'), 'status'))->toBe(['added', 'exists'])
        ->and($shop->position()['receivable'])->toBe('500.00');
    $shop->as('cashier')->post('import', ['kind' => 'customers', 'check' => false, 'rows' => $rows])->assertForbidden();
});

test('DATA-3: every list can be taken out as a spreadsheet, without another shop and without live formulas', function () {
    $shop = shop();
    shop()->product(['name' => 'Secret']);
    $rice = $shop->product(['name' => '=HYPERLINK("x")']);
    $shop->customer(['name' => 'Karim', 'opening_balance' => '500']);
    $shop->sell($rice, '1', ['payments' => [['method' => 'cash', 'amount' => '102']]])->assertCreated();
    $today = now('Asia/Dhaka')->toDateString();
    foreach (['products', 'customers', 'suppliers', 'sales', 'sale_items', 'expenses', 'payments'] as $kind) {
        $file = $shop->get("export?kind={$kind}&from={$today}&to={$today}")->assertOk()->streamedContent();
        expect($file)->toStartWith("\xEF\xBB\xBF")->not->toContain('Secret');
        $kind === 'products' && expect($file)->toContain("'=HYPERLINK");
        $kind === 'customers' && expect($file)->toContain('Karim')->toContain('500.00');
        $kind === 'sales' && expect(substr_count($file, "\n"))->toBe(2);
    }
    $shop->as('cashier')->get('export?kind=sales')->assertForbidden();
});
