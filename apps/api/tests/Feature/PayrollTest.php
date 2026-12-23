<?php

use Illuminate\Support\Str;

function worker(Shop $shop, array $more = []): array
{
    return $shop->post('payroll/workers', $more + ['name' => 'Jamal', 'monthly_salary' => '12000'])->assertCreated()->json('data');
}

function pay(Shop $shop, array $worker, string $kind, string $amount, array $more = [])
{
    return $shop->post("payroll/workers/{$worker['id']}/entries", $more + ['client_id' => (string) Str::uuid(), 'kind' => $kind, 'amount' => $amount] + ($kind === 'payment' ? ['method' => 'cash'] : []));
}

test('PAY-1 a salary is a cost when it is earned, and paying it is not a second cost', function () {
    $shop = shop(['opening_cash' => '50000']);
    $jamal = worker($shop);
    pay($shop, $jamal, 'payment', '3000')->assertConflict()->assertJsonPath('code', 'more_than_earned')->assertJsonPath('details.owed', '0.00');
    pay($shop, $jamal, 'payment', '3000', ['allow_advance' => true])->assertCreated()->assertJsonPath('data.balance', '-3000.00');
    expect($shop->profit()['expenses'])->toBe('0.00');

    $month = now('Asia/Dhaka')->format('Y-m');
    $shop->post('payroll/run', ['month' => $month, 'people' => [['client_id' => (string) Str::uuid(), 'worker_id' => $jamal['id'], 'amount' => '12000']]])->assertCreated();
    pay($shop, $jamal, 'bonus', '1000')->assertCreated();
    pay($shop, $jamal, 'deduction', '500')->assertCreated()->assertJsonPath('data.balance', '9500.00');
    pay($shop, $jamal, 'payment', '9500')->assertCreated()->assertJsonPath('data.balance', '0.00');

    expect($shop->profit()['expenses'])->toBe('12500.00')->and($shop->position())->wages_owed->toBe('0.00')->money->cash->toBe('37500.00');
    $today = now('Asia/Dhaka')->toDateString();
    expect($shop->get("reports/profit-loss?from={$today}&to={$today}")->json('data.expenses'))->toBe([['category' => 'salary', 'amount' => '12500.00']]);
    $shop->get('payroll')->assertJsonPath('data.0.salary_written', '12000.00')->assertJsonPath('data.0.balance', '0.00');
    $shop->assertBooksAgree();
});

test('PAY-2 one salary for one month, in its own month, and never for a month to come', function () {
    $this->travelTo('2027-02-05 06:00:00');
    $shop = shop();
    $jamal = worker($shop);
    $first = pay($shop, $jamal, 'salary', '12000', ['month' => '2027-01'])->assertCreated()->json('data');
    pay($shop, $jamal, 'salary', '12000', ['month' => '2027-01'])->assertConflict()->assertJsonPath('code', 'salary_written');
    pay($shop, $jamal, 'salary', '12000', ['month' => '2027-03'])->assertUnprocessable()->assertJsonPath('code', 'month_not_started');
    expect($shop->get('reports/profit-loss?from=2027-01-01&to=2027-01-31')->json('data.summary.expenses'))->toBe('12000.00')->and($shop->profit()['expenses'])->toBe('0.00');

    $shop->post("payroll/entries/{$first['id']}/reverse", ['reason' => 'Wrong'])->assertOk()->assertJsonPath('data.status', 'reversed');
    pay($shop, $jamal, 'salary', '11000', ['month' => '2027-01'])->assertCreated()->assertJsonPath('data.balance', '11000.00');

    // One wrong name writes nothing for anyone.
    $rina = worker($shop, ['name' => 'Rina']);
    $person = fn (array $w) => ['client_id' => (string) Str::uuid(), 'worker_id' => $w['id'], 'amount' => '5000'];
    $shop->post('payroll/run', ['month' => '2027-01', 'people' => [$person($rina), $person($jamal)]])->assertConflict()->assertJsonPath('details.name', 'Jamal');
    $shop->get("payroll/workers/{$rina['id']}")->assertJsonPath('meta.total', 0);
    $shop->assertBooksAgree();
});

test('PAY-3 wages are private, and a cancelled payment brings the money back', function () {
    $shop = shop(['opening_cash' => '5000']);
    $jamal = worker($shop);
    foreach (['manager', 'cashier'] as $role) {
        $shop->as($role)->get('payroll')->assertForbidden();
    }
    $shop->as('accountant')->get('payroll')->assertOk();
    $entry = pay($shop, $jamal, 'payment', '1000', ['allow_advance' => true])->json('data');
    $shop->post("payroll/entries/{$entry['id']}/reverse", ['reason' => 'x'])->assertOk();
    $shop->post("payroll/entries/{$entry['id']}/reverse", ['reason' => 'x'])->assertConflict();
    expect($shop->position()['money']['cash'])->toBe('5000.00');

    // The cost goes to the branch the person works in, wherever it is written.
    $there = $shop->branch();
    $rina = worker($shop, ['name' => 'Rina', 'branch_id' => $there]);
    pay($shop, $rina, 'salary', '8000', ['month' => now('Asia/Dhaka')->format('Y-m')])->assertCreated();
    expect($shop->profit()['expenses'])->toBe('0.00')->and($shop->at($there)->profit()['expenses'])->toBe('8000.00');
    $shop->assertBooksAgree();
});
