<?php

use Illuminate\Support\Str;

beforeEach(function () {
    $this->shop = shop();
    $this->rice = $this->shop->product(['opening_stock' => '10', 'purchase_cost' => '40']);
    $this->supplier = $this->shop->post('suppliers', ['name' => 'Mill'])->json('data');
    $this->buy = fn (array $data = [], array $item = []) => $this->shop->post('purchases', $data + [
        'client_id' => (string) Str::uuid(), 'supplier_id' => $this->supplier['id'],
        'items' => [$item + ['variant_id' => $this->rice['id'], 'quantity' => '10', 'unit_cost' => '60']],
    ])->assertCreated()->json('data');
    $this->return = fn (array $bill, string $quantity, array $data = [], array $item = []) => $this->shop->post("purchases/{$bill['id']}/returns", $data + [
        'client_id' => (string) Str::uuid(), 'items' => [$item + ['purchase_item_id' => $bill['items'][0]['id'], 'quantity' => $quantity]],
        'settle' => 'due_first', 'method' => 'cash', 'reason' => 'Damp',
    ]);
    $this->owed = fn () => $this->shop->get('suppliers')->json('data.0.balance');
});

it('lowers what the shop owes and takes the goods out at average cost', function () {
    $bill = ($this->buy)();
    ($this->return)($bill, '4')->assertCreated()->assertJsonPath('data.returns.0.total', '240.00')->assertJsonPath('data.returns.0.credited', '240.00')
        ->assertJsonPath('data.returns.0.refunded', '0.00')->assertJsonPath('data.items.0.returned', '4.000');
    expect(($this->owed)())->toBe('360.00');
    $stock = $this->shop->get('products')->json('data.0');
    // 20 kg at 50 on average: 16 kg are left, worth 800. The other 40 lowers the cost of goods.
    expect((float) $stock['stock'])->toBe(16.0)->and($this->shop->position()['stock_value'])->toBe('800.00')
        ->and($this->shop->profit()['cost_of_goods'])->toBe('-40.00');
    $this->shop->get("suppliers/{$this->supplier['id']}")->assertOk()->assertJsonFragment(['type' => 'purchase_return']);
    $this->shop->assertBooksAgree();
});

it('takes money back when nothing is owed', function () {
    $bill = ($this->buy)(['paid' => '600', 'method' => 'cash']);
    ($this->return)($bill, '1', ['method' => 'bkash'])->assertCreated()->assertJsonPath('data.returns.0.refunded', '60.00');
    expect(($this->owed)())->toBe('0.00');
    $this->shop->assertBooksAgree();
});

it('works for a bill without a supplier', function () {
    $bill = ($this->buy)(['supplier_id' => null, 'paid' => '600', 'method' => 'cash']);
    ($this->return)($bill, '10')->assertCreated()->assertJsonPath('data.returns.0.refunded', '600.00');
    $this->shop->assertBooksAgree();
});

it('never returns more than was bought or more than is on the shelf', function () {
    $bill = ($this->buy)();
    ($this->return)($bill, '7')->assertCreated();
    ($this->return)($bill, '4')->assertConflict()->assertJsonPath('code', 'return_too_many')->assertJsonPath('details.available', '3.000');
    $this->shop->sell($this->rice, '11', ['payments' => [['method' => 'cash', 'amount' => '2000']]])->assertCreated();
    ($this->return)($bill, '3')->assertConflict()->assertJsonPath('code', 'insufficient_stock');
    $this->shop->assertBooksAgree();
});

it('splits an odd amount over several returns without losing a poisha', function () {
    $bill = ($this->buy)([], ['quantity' => '3', 'unit_cost' => '33.33']);
    foreach (range(1, 3) as $i) {
        ($this->return)($bill, '1')->assertCreated();
    }
    expect(($this->owed)())->toBe('0.00');
    $this->shop->assertBooksAgree();
});

it('records the same return once', function () {
    $bill = ($this->buy)();
    $id = (string) Str::uuid();
    ($this->return)($bill, '2', ['client_id' => $id])->assertCreated();
    ($this->return)($bill, '2', ['client_id' => $id])->assertCreated()->assertJsonCount(1, 'data.returns');
    expect(($this->owed)())->toBe('480.00');
});

it('takes serial numbers and dated goods out with the return', function () {
    $phone = $this->shop->product(['name' => 'Phone', 'unit' => 'pc', 'opening_stock' => '0', 'purchase_cost' => '0', 'tracks_serials' => true]);
    $bill = ($this->buy)([], ['variant_id' => $phone['id'], 'quantity' => '2', 'unit_cost' => '900', 'serials' => ['A', 'B']]);
    ($this->return)($bill, '1')->assertConflict()->assertJsonPath('code', 'serials_required');
    ($this->return)($bill, '1', [], ['serials' => ['X']])->assertConflict()->assertJsonPath('code', 'serial_unavailable');
    ($this->return)($bill, '1', [], ['serials' => ['A']])->assertCreated();
    expect($this->shop->get('serials?serial=A')->json('data.0.status'))->toBe('sent_back');

    $date = now()->addDays(40)->toDateString();
    $bill = ($this->buy)([], ['expires_on' => $date, 'batch_no' => 'K1']);
    ($this->return)($bill, '4')->assertCreated();
    $this->shop->get("products/{$this->rice['id']}/lots")->assertJsonPath('data.0.quantity', '6.000');
    $this->shop->assertBooksAgree();
});

it('is closed to cashiers', function () {
    $bill = ($this->buy)();
    $this->shop->as('cashier')->post("purchases/{$bill['id']}/returns", [])->assertForbidden();
});
