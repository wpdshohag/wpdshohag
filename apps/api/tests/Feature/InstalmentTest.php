<?php

use Illuminate\Support\Str;

beforeEach(function () {
    $this->shop = shop();
    $this->fridge = $this->shop->product(['name' => 'Fridge', 'unit' => 'pc', 'sale_price' => '30000', 'purchase_cost' => '25000']);
    $this->customer = $this->shop->customer();
    $this->on = fn (int $days) => now('Asia/Dhaka')->addDays($days)->toDateString();
    $this->plan = fn (array $parts, array $data = []) => $this->shop->sell($this->fridge, '1', $data + [
        'customer_id' => $this->customer['id'], 'payments' => [['method' => 'cash', 'amount' => '10000']],
        'instalments' => array_map(fn ($days, $amount) => ['due_on' => ($this->on)($days), 'amount' => $amount], array_keys($parts), $parts),
    ]);
    $this->pay = fn (array $sale, string $amount, ?string $id = null) => $this->shop->post("instalments/{$sale['id']}/payments", ['client_id' => $id ?? (string) Str::uuid(), 'amount' => $amount, 'method' => 'cash']);
});

it('collects a plan part by part and moves the promised day along', function () {
    $sale = ($this->plan)([30 => '10000', 60 => '10000'])->assertCreated()->assertJsonCount(2, 'data.instalments')->json('data');
    expect($this->shop->get('customers')->json('data.0.due_date'))->toBe(($this->on)(30));

    $id = (string) Str::uuid();
    ($this->pay)($sale, '12000', $id)->assertCreated()->assertJsonPath('data.balance', '8000.00');
    ($this->pay)($sale, '12000', $id)->assertCreated()->assertJsonPath('data.balance', '8000.00');
    $this->shop->get('instalments')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.remaining', '8000.00')->assertJsonPath('data.0.overdue', '0.00')
        ->assertJsonPath('data.0.next.due_on', ($this->on)(60))->assertJsonPath('data.0.next.paid', '2000.00');
    expect($this->shop->get('customers')->json('data.0.due_date'))->toBe(($this->on)(60));

    ($this->pay)($sale, '8001')->assertConflict()->assertJsonPath('code', 'more_than_due');
    ($this->pay)($sale, '8000')->assertCreated();
    $this->shop->get('instalments')->assertJsonCount(0, 'data');
    $this->shop->get("sales/{$sale['id']}")->assertJsonPath('data.instalments.1.paid', '10000.00');
    $this->shop->assertBooksAgree();
});

it('says how much is overdue', function () {
    $this->travelTo(now()->subDays(40));
    $sale = ($this->plan)([30 => '10000', 60 => '10000'])->assertCreated()->json('data');
    $this->travelBack();
    $this->shop->get('instalments')->assertJsonPath('data.0.overdue', '10000.00')->assertJsonPath('data.0.remaining', '20000.00');
    ($this->pay)($sale, '4000')->assertCreated();
    $this->shop->get('instalments')->assertJsonPath('data.0.overdue', '6000.00');
});

it('refuses parts that do not add up to the due', function () {
    ($this->plan)([30 => '10000', 60 => '9999'])->assertUnprocessable()->assertJsonPath('code', 'instalments_do_not_add_up');
    ($this->plan)([60 => '10000', 30 => '10000'])->assertUnprocessable();
});

it('counts general Baki payments and returned goods against the plan', function () {
    $sale = ($this->plan)([30 => '20000'])->assertCreated()->json('data');
    $this->shop->post("customers/{$this->customer['id']}/payments", ['client_id' => (string) Str::uuid(), 'amount' => '15000', 'method' => 'cash'])->assertCreated();
    $this->shop->get('instalments')->assertJsonPath('data.0.remaining', '5000.00');
    $this->shop->post("sales/{$sale['id']}/returns", [
        'client_id' => (string) Str::uuid(), 'items' => [['sale_item_id' => $sale['items'][0]['id'], 'quantity' => '1']],
        'settle' => 'due_first', 'method' => 'cash', 'reason' => 'Broken', 'restock' => true,
    ])->assertCreated();
    $this->shop->get('instalments')->assertJsonCount(0, 'data');
    $this->shop->assertBooksAgree();
});

it('drops the plan of a cancelled sale', function () {
    $sale = ($this->plan)([30 => '20000'])->json('data');
    $this->shop->post("sales/{$sale['id']}/reverse", ['reason' => 'Mistake'])->assertOk();
    $this->shop->get('instalments')->assertJsonCount(0, 'data');
});
