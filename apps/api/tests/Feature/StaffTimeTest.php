<?php

use Illuminate\Support\Str;

function markDay(Shop $shop, string $date, array $marks)
{
    return $shop->call('PUT', 'attendance', ['date' => $date, 'marks' => array_map(fn ($id, $status) => ['worker_id' => $id, 'status' => $status], array_keys($marks), $marks)]);
}

function staff(Shop $shop, array $more = []): array
{
    return $shop->post('payroll/workers', $more + ['name' => 'Jamal', 'monthly_salary' => '12000'])->assertCreated()->json('data');
}

function wageRun(Shop $shop, array ...$rows)
{
    return $shop->post('payroll/run', ['month' => now('Asia/Dhaka')->format('Y-m'), 'people' => array_map(fn (array $row) => $row + ['client_id' => (string) Str::uuid()], $rows)]);
}

function commissionOf(Shop $shop, array $worker): string
{
    return $shop->get("payroll/workers/{$worker['id']}")->assertOk()->json('meta.commission_due');
}

test('TIME-1 a day is marked once per person, corrected on the record, and missed days suggest a cut', function () {
    $this->travelTo('2027-06-20 06:00:00');
    $shop = shop();
    [$jamal, $rina] = [staff($shop), staff($shop, ['name' => 'Rina'])];
    markDay($shop, '2027-06-18', [$jamal['id'] => 'absent', $rina['id'] => 'present'])->assertOk()->assertJsonPath('data.0.status', 'absent');
    markDay($shop, '2027-06-19', [$jamal['id'] => 'half', $rina['id'] => 'leave'])->assertOk();
    markDay($shop, '2027-06-20', [$jamal['id'] => 'absent'])->assertOk()->assertJsonPath('data.1.status', null);
    markDay($shop, '2027-06-21', [$jamal['id'] => 'present'])->assertUnprocessable()->assertJsonPath('code', 'day_not_started');
    markDay($shop, '2027-06-20', [$jamal['id'] => 'late'])->assertUnprocessable();

    // 1.5 days of a 30 day month. Leave costs nothing.
    $shop->get('payroll')->assertJsonPath('data.0.cut', '1000.00')->assertJsonPath('data.0.attendance.absent', 2)->assertJsonPath('data.1.cut', '0.00');
});

test('TIME-2 a corrected or removed mark stays in the activity log', function () {
    $this->travelTo('2027-06-20 06:00:00');
    $shop = shop();
    $jamal = staff($shop);
    foreach (['absent', 'absent', 'present', null] as $status) {
        markDay($shop, '2027-06-20', [$jamal['id'] => $status])->assertOk()->assertJsonPath('data.0.status', $status);
    }
    $changes = collect($shop->get('activity')->json('data'))->where('action', 'attendance.changed')->pluck('data')->map(fn ($d) => [$d['from'], $d['to']])->values()->all();
    expect($changes)->toEqualCanonicalizing([['absent', 'present'], ['present', null]]);
});

test('TIME-3 a manager keeps attendance without seeing wages, and only for people they may see', function () {
    $shop = shop();
    $jamal = staff($shop);
    $today = now('Asia/Dhaka')->toDateString();
    $manager = $shop->as('manager');
    markDay($manager, $today, [$jamal['id'] => 'present'])->assertOk()->assertJsonMissingPath('data.0.monthly_salary');
    $manager->get('attendance/month')->assertOk()->assertJsonPath("data.0.days.{$today}", 'present')->assertJsonPath('data.0.present', 1)->assertJsonMissingPath('data.0.monthly_salary');
    $manager->get('payroll')->assertForbidden();
    $shop->as('cashier')->get('attendance')->assertForbidden();

    $other = staff(shop());
    markDay($shop, $today, [$jamal['id'] => 'absent', $other['id'] => 'absent'])->assertNotFound();
    $shop->get('attendance')->assertJsonPath('data.0.status', 'present');
});

test('COM-1 commission follows what was really sold: after discount, VAT, returns and cancelled sales', function () {
    $shop = shop(['opening_cash' => '5000']);
    $rice = $shop->product();
    $jamal = staff($shop, ['commission_rate' => '5']);
    $cash = fn (string $amount) => ['payments' => [['method' => 'cash', 'amount' => $amount]]];
    $shop->sell($rice, '1', $cash('102'))->assertCreated()->assertJsonPath('data.seller', null);
    $sale = $shop->sell($rice, '2', ['seller_id' => $jamal['id'], 'invoice_discount' => '4'] + $cash('200'))->assertCreated()->assertJsonPath('data.seller', 'Jamal')->json('data');
    expect(commissionOf($shop, $jamal))->toBe('10.00');

    wageRun($shop, ['worker_id' => $jamal['id'], 'kind' => 'commission', 'amount' => '12'])->assertConflict()->assertJsonPath('code', 'commission_changed')->assertJsonPath('details.due', '10.00');
    wageRun($shop, ['worker_id' => $jamal['id'], 'amount' => '12000'], ['worker_id' => $jamal['id'], 'kind' => 'commission', 'amount' => '10'])->assertCreated();
    $shop->get('payroll')->assertJsonPath('data.0.balance', '12010.00')->assertJsonPath('data.0.commission_due', '0.00');
    expect($shop->profit()['expenses'])->toBe('12010.00');

    // Half comes back after the commission was written. The next one is lower by that much.
    $shop->post("sales/{$sale['id']}/returns", ['client_id' => (string) Str::uuid(), 'items' => [['sale_item_id' => $sale['items'][0]['id'], 'quantity' => '1']], 'settle' => 'refund', 'method' => 'cash', 'restock' => true, 'reason' => 'x'])->assertCreated();
    expect(commissionOf($shop, $jamal))->toBe('-5.00');
    wageRun($shop, ['worker_id' => $jamal['id'], 'kind' => 'commission', 'amount' => '5'])->assertConflict();
    $next = $shop->sell($rice, '3', ['seller_id' => $jamal['id']] + $cash('306'))->json('data');
    expect(commissionOf($shop, $jamal))->toBe('10.30');
    $shop->post("sales/{$next['id']}/reverse", ['reason' => 'x'])->assertOk();
    expect(commissionOf($shop, $jamal))->toBe('-5.00');

    // Cancelling the written commission makes it owed again.
    $entry = collect($shop->get("payroll/workers/{$jamal['id']}")->json('data'))->firstWhere('kind', 'commission');
    $shop->post("payroll/entries/{$entry['id']}/reverse", ['reason' => 'x'])->assertOk();
    expect(commissionOf($shop, $jamal))->toBe('5.00');
    $shop->assertBooksAgree();
});

test('COM-2 the rate stays with the sale, and VAT earns nothing', function () {
    $shop = shop();
    $shop->call('PATCH', 'shop', ['vat_rate' => '15'])->assertOk();
    $rice = $shop->product(['sale_price' => '115']);
    $jamal = staff($shop, ['commission_rate' => '10']);
    $sell = fn () => $shop->sell($rice, '1', ['seller_id' => $jamal['id'], 'payments' => [['method' => 'cash', 'amount' => '115']]])->assertCreated();
    $sell();
    $shop->call('PATCH', "payroll/workers/{$jamal['id']}", ['commission_rate' => '2'])->assertOk();
    $sell();
    expect(commissionOf($shop, $jamal))->toBe('12.00');
    $shop->get("payroll/workers/{$jamal['id']}")->assertJsonPath('meta.month.sold', '200.00');
    $shop->call('PATCH', "payroll/workers/{$jamal['id']}", ['commission_rate' => '101'])->assertUnprocessable();
});

test('COM-3 a sale belongs to the person signed in at the till unless someone else is chosen', function () {
    $shop = shop();
    $rice = $shop->product();
    $cashier = $shop->as('cashier');
    $jamal = staff($shop, ['commission_rate' => '1', 'user_id' => $cashier->user->id]);
    $rina = staff($shop, ['name' => 'Rina', 'commission_rate' => '1']);
    staff($shop, ['name' => 'Sumon']);
    $shop->post('payroll/workers', ['name' => 'Twice', 'monthly_salary' => '1', 'user_id' => $cashier->user->id])->assertUnprocessable();
    $shop->post('payroll/workers', ['name' => 'Stranger', 'monthly_salary' => '1', 'user_id' => shop()->user->id])->assertUnprocessable();
    expect($cashier->get('sellers')->assertOk()->json('data'))->toBe([['id' => $jamal['id'], 'name' => 'Jamal', 'me' => true], ['id' => $rina['id'], 'name' => 'Rina', 'me' => false]]);

    $paid = ['payments' => [['method' => 'cash', 'amount' => '102']]];
    $cashier->sell($rice, '1', $paid)->assertJsonPath('data.seller', 'Jamal');
    $cashier->sell($rice, '1', ['seller_id' => $rina['id']] + $paid)->assertJsonPath('data.seller', 'Rina');
    $cashier->sell($rice, '1', ['seller_id' => null] + $paid)->assertJsonPath('data.seller', null);
    $cashier->sell($rice, '1', ['seller_id' => staff(shop())['id']] + $paid)->assertNotFound();
});
