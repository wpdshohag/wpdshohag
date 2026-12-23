<?php

use Illuminate\Support\Str;

beforeEach(function () {
    $this->shop = shop();
    $this->phone = $this->shop->product(['name' => 'Redmi 13', 'unit' => 'pc', 'sale_price' => '15000', 'opening_stock' => '0', 'purchase_cost' => '0', 'tracks_serials' => true, 'warranty_months' => 12]);
    $this->supplier = $this->shop->post('suppliers', ['name' => 'Importer'])->json('data');
    $this->buy = fn (array $serials, ?int $quantity = null) => $this->shop->post('purchases', [
        'client_id' => (string) Str::uuid(), 'supplier_id' => $this->supplier['id'],
        'items' => [['variant_id' => $this->phone['id'], 'quantity' => (string) ($quantity ?? count($serials)), 'unit_cost' => '13000', 'serials' => $serials]],
    ]);
    $this->sale = fn (array $serials, array $data = []) => $this->shop->post('sales', $data + [
        'client_id' => (string) Str::uuid(),
        'items' => [['variant_id' => $this->phone['id'], 'quantity' => (string) max(1, count($serials)), 'unit_price' => '15000.00', 'serials' => $serials]],
        'payments' => [['method' => 'cash', 'amount' => '15000']],
    ]);
    $this->status = fn (string $serial) => $this->shop->get("serials?serial={$serial}")->assertOk()->json('data.0.status');
});

it('follows one piece from the bill to the customer, with its warranty', function () {
    ($this->buy)(['imei-1', 'IMEI-2'])->assertCreated();
    $customer = $this->shop->customer(['name' => 'Rina']);
    $until = now('Asia/Dhaka')->toImmutable()->addMonthsNoOverflow(12)->toDateString();

    ($this->sale)([' IMEI-1 '], ['customer_id' => $customer['id']])->assertCreated()
        ->assertJsonPath('data.items.0.serials', ['IMEI-1'])->assertJsonPath('data.items.0.warranty_until', $until);
    $this->shop->get('serials?serial=imei-1')->assertJsonPath('data.0.status', 'sold')->assertJsonPath('data.0.sales.0.customer.name', 'Rina')
        ->assertJsonPath('data.0.sales.0.warranty_until', $until)->assertJsonPath('data.0.sales.0.with_customer', true);
    // The till finds a phone in stock by its IMEI, and no longer finds the sold one.
    expect($this->shop->get('products?search=imei-2')->json('data'))->toHaveCount(1)
        ->and($this->shop->get('products?search=imei-1')->json('data'))->toHaveCount(0);
    $this->shop->assertBooksAgree();
});

it('needs one number for each piece and never sells a piece twice', function () {
    ($this->buy)(['A', 'B', 'C'])->assertCreated();
    expect($this->shop->get("products/{$this->phone['id']}/serials")->assertOk()->json('data'))->toBe(['A', 'B', 'C'])
        ->and($this->shop->get("products/{$this->phone['id']}")->json('data.tracks_serials'))->toBeTrue();
    ($this->sale)([])->assertConflict()->assertJsonPath('code', 'serials_required');
    ($this->sale)(['A'])->assertCreated();
    ($this->sale)(['A'])->assertConflict()->assertJsonPath('code', 'serial_unavailable');
    ($this->sale)(['B', 'b'])->assertConflict()->assertJsonPath('code', 'serial_repeated');
    $flags = ($this->sale)(['A'], ['offline' => true, 'sold_at' => now()->toJSON()])->assertCreated()->json('data.flags');
    expect($flags[0]['code'])->toBe('serial_unavailable');
    $flags = ($this->sale)([], ['offline' => true, 'sold_at' => now()->toJSON()])->assertCreated()->json('data.flags');
    expect($flags[0]['code'])->toBe('serials_required');
});

it('checks numbers on a purchase', function () {
    ($this->buy)(['A'], 2)->assertConflict()->assertJsonPath('code', 'serials_required');
    ($this->buy)([], 1)->assertCreated();
    ($this->buy)(['A'])->assertCreated();
    ($this->buy)(['A'])->assertConflict()->assertJsonPath('code', 'serial_exists');
});

it('takes a piece back into stock, or puts it aside as damaged', function () {
    ($this->buy)(['A', 'B'])->assertCreated();
    foreach ([['A', true, 'in_stock'], ['B', false, 'damaged']] as [$serial, $restock, $status]) {
        $sale = ($this->sale)([$serial])->json('data');
        $return = fn (string $number) => $this->shop->post("sales/{$sale['id']}/returns", [
            'client_id' => (string) Str::uuid(), 'items' => [['sale_item_id' => $sale['items'][0]['id'], 'quantity' => '1', 'serials' => [$number]]],
            'settle' => 'refund', 'method' => 'cash', 'reason' => 'Screen', 'restock' => $restock,
        ]);
        $return('Z')->assertConflict()->assertJsonPath('code', 'serial_not_sold_here');
        $return($serial)->assertCreated();
        expect(($this->status)($serial))->toBe($status);
    }
    $this->shop->assertBooksAgree();
});

it('frees the numbers when a sale is cancelled', function () {
    ($this->buy)(['A'])->assertCreated();
    $sale = ($this->sale)(['A'])->json('data');
    $this->shop->post("sales/{$sale['id']}/reverse", ['reason' => 'Mistake'])->assertOk();
    expect(($this->status)('A'))->toBe('in_stock');
    ($this->sale)(['A'])->assertCreated();
});

it('hides other cashiers\' customers from a cashier who looks up a number', function () {
    ($this->buy)(['A'])->assertCreated();
    ($this->sale)(['A'])->assertCreated();
    expect($this->shop->as('cashier')->get('serials?serial=A')->assertOk()->json('data.0.sales'))->toBe([]);
});
