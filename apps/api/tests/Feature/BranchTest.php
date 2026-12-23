<?php

use Illuminate\Support\Str;

function sendGoods(Shop $shop, string $to, array $items, array $more = [])
{
    return $shop->post('transfers', $more + ['client_id' => (string) Str::uuid(), 'to_branch_id' => $to, 'items' => $items]);
}

test('BRANCH-1 each branch has its own stock, and sending goods moves them at their cost', function () {
    $shop = shop();
    $rice = $shop->product();
    $there = $shop->at($shop->branch());

    expect($there->get("products/{$rice['id']}")->json('data.stock'))->toBe('0.000');
    $there->sell($rice, '1', ['payments' => [['method' => 'cash', 'amount' => '102']]])->assertConflict()->assertJsonPath('code', 'insufficient_stock');

    sendGoods($shop, $there->branch, [['variant_id' => $rice['id'], 'quantity' => '4']], ['note' => 'Weekly'])
        ->assertCreated()->assertJsonPath('data.direction', 'out')->assertJsonPath('data.value', '200.00');
    expect($shop->get("products/{$rice['id']}")->json('data'))->stock->toBe('6.000')->stock_value->toBe('300.00')
        ->elsewhere->toHaveCount(1)->elsewhere->{0}->quantity->toBe('4.000');
    expect($there->get("products/{$rice['id']}")->json('data'))->stock->toBe('4.000')->average_cost->toBe('50.00');
    $there->get('transfers')->assertJsonPath('data.0.direction', 'in');

    $there->sell($rice, '1', ['payments' => [['method' => 'cash', 'amount' => '102']]])->assertCreated();
    sendGoods($shop, $there->branch, [['variant_id' => $rice['id'], 'quantity' => '7']])->assertConflict()->assertJsonPath('code', 'insufficient_stock');
    sendGoods($shop, $shop->get('branches')->json('data.0.id'), [['variant_id' => $rice['id'], 'quantity' => '1']])->assertStatus(422);

    // A transfer is never profit or loss.
    expect($shop->profit()['net_profit'])->toBe('0.00')->and($there->profit())->net_profit->toBe('52.00')->cost_of_goods->toBe('50.00');
    $shop->assertBooksAgree();
});

test('BRANCH-2 the cash box belongs to its branch, and the reports show one branch or all', function () {
    $shop = shop(['opening_cash' => '1000']);
    $rice = $shop->product();
    $there = $shop->at($shop->branch());
    sendGoods($shop, $there->branch, [['variant_id' => $rice['id'], 'quantity' => '4']])->assertCreated();
    $there->sell($rice, '2', ['payments' => [['method' => 'cash', 'amount' => '104'], ['method' => 'bkash', 'amount' => '100']]])->assertCreated();
    $shop->sell($rice, '1', ['payments' => [['method' => 'cash', 'amount' => '102']]])->assertCreated();

    expect($shop->get('cashbook')->json('data.balance'))->toBe('1102.00')->and($there->get('cashbook')->json('data.balance'))->toBe('104.00');
    // The bKash account is one for the whole shop.
    expect($shop->get('dashboard')->json('data.position.money'))->cash->toBe('1102.00')->bkash->toBe('100.00');
    $all = $shop->get('dashboard?branches=all')->assertOk()->json('data');
    expect($all['position']['money']['cash'])->toBe('1206.00')->and($all['today']['net_sales'])->toBe('306.00')->and($all['sales_count'])->toBe(2)
        ->and($all['position']['stock_value'])->toBe('350.00');
    expect($there->get('dashboard')->json('data'))->sales_count->toBe(1)->position->stock_value->toBe('100.00');
    expect($shop->get('sales')->json('meta.total'))->toBe(1)->and($shop->get('sales?branches=all')->json('meta.total'))->toBe(2);

    $move = ['kind' => 'to_branch', 'method' => 'cash', 'amount' => '50', 'to_branch_id' => $shop->get('branches')->json('data.0.id')];
    $there->post('cashbook/moves', ['client_id' => (string) Str::uuid(), 'amount' => '500'] + $move)->assertConflict()->assertJsonPath('code', 'not_enough_cash');
    $there->post('cashbook/moves', ['client_id' => (string) Str::uuid(), 'method' => 'bkash'] + $move)->assertUnprocessable();
    $there->post('cashbook/moves', ['client_id' => (string) Str::uuid()] + $move)->assertCreated();
    expect($shop->get('cashbook')->json('data.balance'))->toBe('1152.00')->and($there->get('cashbook')->json('data.balance'))->toBe('54.00');

    // Counting one box leaves the other alone.
    $there->post('cashbook/counts', ['client_id' => (string) Str::uuid(), 'expected' => '54', 'counted' => '50'])->assertCreated();
    expect($shop->get('cashbook')->json('data.balance'))->toBe('1152.00')->and($shop->get('cashbook')->json('data.counts'))->toBe([])
        ->and($shop->profit()['cash_difference'])->toBe('0.00');
    $shop->assertBooksAgree();
});

test('BRANCH-3 a sale is taken back in the branch that made it', function () {
    $shop = shop();
    $rice = $shop->product();
    $there = $shop->at($shop->branch());
    $sale = $shop->sell($rice, '2', ['payments' => [['method' => 'cash', 'amount' => '204']]])->json('data');
    $return = ['client_id' => (string) Str::uuid(), 'items' => [['sale_item_id' => $sale['items'][0]['id'], 'quantity' => '1']], 'settle' => 'refund', 'method' => 'cash', 'restock' => true, 'reason' => 'x'];

    $there->get("sales/{$sale['id']}")->assertOk()->assertJsonPath('data.branch.name', 'মূল দোকান');
    $there->post("sales/{$sale['id']}/reverse", ['reason' => 'x'])->assertConflict()->assertJsonPath('code', 'other_branch')->assertJsonPath('details.branch', 'মূল দোকান');
    $there->post("sales/{$sale['id']}/returns", $return)->assertConflict()->assertJsonPath('code', 'other_branch');
    $shop->post("sales/{$sale['id']}/returns", $return)->assertCreated();
    $shop->assertBooksAgree();
});

test('BRANCH-4 an employee of one branch cannot open another or see it in the totals', function () {
    $shop = shop();
    $there = $shop->branch();
    $manager = $shop->as('manager');
    $member = collect($shop->get('employees')->json('data'))->firstWhere('role', 'manager');
    $shop->call('PATCH', "employees/{$member['id']}", ['branch_id' => $there])->assertOk()->assertJsonPath('data.branch.name', 'Mirpur');
    $shop->call('PATCH', "employees/{$member['id']}", ['branch_id' => shop()->get('branches')->json('data.0.id')])->assertUnprocessable();

    $main = $shop->get('branches')->json('data.0.id');
    $manager->get('cashbook')->assertOk();
    $manager->at($there)->get('dashboard')->assertOk();
    $manager->at($main)->get('dashboard')->assertForbidden()->assertJsonPath('code', 'branch_not_available');
    $manager->get('dashboard?branches=all')->assertForbidden();
    $shop->at((string) Str::uuid())->get('dashboard')->assertForbidden();
    $shop->at(shop()->get('branches')->json('data.0.id'))->get('dashboard')->assertForbidden();
    app('auth')->forgetGuards();
    $me = test()->actingAs($manager->user->fresh(), 'web')->getJson('/api/v1/auth/me')->assertOk()->json('data.shops.0');
    expect(array_column($me['branches'], 'name'))->toBe(['Mirpur']);
    $manager->post('branches', ['name' => 'Mine'])->assertForbidden();
});

test('BRANCH-5 the plan decides how many branches fit, and a branch closes only when it is empty', function () {
    $shop = shop();
    $rice = $shop->product();
    $second = $shop->branch();
    $shop->post('branches', ['name' => ' mirpur'])->assertConflict()->assertJsonPath('code', 'branch_exists');
    $shop->branch('Uttara');
    $shop->post('branches', ['name' => 'Fourth'])->assertStatus(402)->assertJsonPath('details.what', 'branches');

    sendGoods($shop, $second, [['variant_id' => $rice['id'], 'quantity' => '4']])->assertCreated();
    $shop->call('PATCH', "branches/{$second}", ['is_active' => false])->assertConflict()->assertJsonPath('code', 'branch_not_empty');
    $main = $shop->get('branches')->json('data.0.id');
    sendGoods($shop->at($second), $main, [['variant_id' => $rice['id'], 'quantity' => '4']])->assertCreated();
    $shop->call('PATCH', "branches/{$second}", ['is_active' => false])->assertOk();
    $shop->call('PATCH', "branches/{$main}", ['is_active' => false])->assertConflict()->assertJsonPath('code', 'main_branch');

    $shop->at($second)->get('sales')->assertOk();
    $shop->at($second)->sell($rice, '1')->assertConflict()->assertJsonPath('code', 'branch_closed');
    $shop->post('branches', ['name' => 'Fourth'])->assertCreated();
    $shop->call('PATCH', "branches/{$second}", ['is_active' => true])->assertStatus(402);
});

test('BRANCH-6 dates and serial numbers travel with the goods', function () {
    $shop = shop(['business_type' => 'electronics']);
    $milk = $shop->product(['name' => 'Milk', 'expires_on' => '2099-05-01', 'batch_no' => 'B1', 'tracks_expiry' => true]);
    $phone = $shop->product(['name' => 'Phone', 'opening_stock' => '2', 'tracks_serials' => true, 'unit' => 'pc']);
    $there = $shop->at($shop->branch());

    sendGoods($shop, $there->branch, [['variant_id' => $phone['id'], 'quantity' => '1']])->assertConflict()->assertJsonPath('code', 'serials_required');
    sendGoods($shop, $there->branch, [['variant_id' => $phone['id'], 'quantity' => '1', 'serials' => ['im1']], ['variant_id' => $milk['id'], 'quantity' => '3']])->assertCreated();
    expect($shop->get("products/{$milk['id']}/lots")->json('data'))->toHaveCount(1)->{0}->quantity->toBe('7.000');
    expect($there->get("products/{$milk['id']}/lots")->json('data'))->toHaveCount(1)->{0}->toMatchArray(['quantity' => '3.000', 'batch_no' => 'B1', 'expires_on' => '2099-05-01']);
    expect($there->get("products/{$phone['id']}/serials")->json('data'))->toBe(['IM1'])->and($shop->get("products/{$phone['id']}/serials")->json('data'))->toBe([]);

    $sell = fn (Shop $s) => $s->post('sales', ['client_id' => (string) Str::uuid(), 'items' => [['variant_id' => $phone['id'], 'quantity' => '1', 'unit_price' => '102.00', 'serials' => ['IM1']]], 'payments' => [['method' => 'cash', 'amount' => '102']]]);
    $sell($shop)->assertConflict()->assertJsonPath('code', 'serial_elsewhere')->assertJsonPath('details.branch', 'Mirpur');
    $sell($there)->assertCreated();
    $there->assertBooksAgree();
});

test('BRANCH-7 goods that arrive after they were sold bring their real cost', function () {
    $shop = shop();
    $shop->call('PATCH', 'shop', ['allow_negative_stock' => true])->assertOk();
    $rice = $shop->product();
    $there = $shop->at($shop->branch());
    $there->sell($rice, '2', ['payments' => [['method' => 'cash', 'amount' => '204']]])->assertCreated();
    expect($there->profit()['cost_of_goods'])->toBe('0.00');
    sendGoods($shop, $there->branch, [['variant_id' => $rice['id'], 'quantity' => '5']])->assertCreated();
    expect($there->profit()['cost_of_goods'])->toBe('100.00')->and($there->get("products/{$rice['id']}")->json('data'))->stock->toBe('3.000')->stock_value->toBe('150.00');
    $shop->assertBooksAgree();
});

test('BRANCH-8 a transfer sent twice counts once, and another shop cannot reach it', function () {
    $shop = shop();
    $rice = $shop->product();
    $there = $shop->branch();
    $body = ['client_id' => (string) Str::uuid(), 'to_branch_id' => $there, 'items' => [['variant_id' => $rice['id'], 'quantity' => '1']]];
    $id = $shop->post('transfers', $body)->assertCreated()->json('data.id');
    $shop->post('transfers', $body)->assertOk()->assertJsonPath('data.id', $id);
    expect($shop->get("products/{$rice['id']}")->json('data.stock'))->toBe('9.000');
    shop()->get("transfers/{$id}")->assertNotFound();
    $shop->as('cashier')->get('transfers')->assertForbidden();

    // A product that was never in a branch is not running low there.
    $shop->product(['name' => 'Oil', 'min_stock' => '20']);
    expect($shop->get('dashboard')->json('data.low_stock'))->toBe(1)->and($shop->at($there)->get('dashboard')->json('data.low_stock'))->toBe(0);
    foreach (['products', 'sales', 'expenses', 'payments', 'sale_items'] as $kind) {
        $shop->get("export?kind={$kind}")->assertOk();
    }
});
