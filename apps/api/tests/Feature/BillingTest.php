<?php

use App\Models\Plan;
use App\Models\PlatformSetting;
use App\Models\Subscription;
use App\Models\SubscriptionPayment;
use App\Support\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;

function subscription(Shop $shop, array $data): void
{
    TenantContext::asPlatform(fn () => Subscription::findOrFail($shop->id)->update($data));
}

function transfer(Shop $shop, array $data = [])
{
    PlatformSetting::write('transfer_numbers', ['bkash' => '01700000000', 'nagad' => null]);

    return $shop->post('billing/pay', $data + ['plan' => 'starter', 'months' => 1, 'gateway' => 'transfer', 'channel' => 'bkash', 'sender' => '01711111111', 'transaction_id' => 'TRX'.random_int(1000000, 9999999)]);
}

function useSslCommerz(): void
{
    config(['dokanos.billing.sslcommerz' => ['store_id' => 'shop', 'store_password' => 'hidden-word', 'sandbox' => true, 'email' => 'pay@example.test']]);
}

test('BILL-1: a new shop starts with a trial, once per person', function () {
    $shop = shop();
    $shop->get('shop')->assertJsonPath('data.plan.status', 'trial')->assertJsonPath('data.plan.id', 'business');
    shop(user: $shop->user)->get('shop')->assertJsonPath('data.plan.status', 'free')->assertJsonPath('data.plan.id', 'free');
});

test('BILL-2: when the trial ends the shop goes on selling, but cannot add more than the free plan holds', function () {
    $shop = shop();
    $product = $shop->product();
    DB::table('plans')->where('id', 'free')->update(['max_products' => 1, 'max_staff' => 0]);
    $this->travel(15)->days();

    $shop->get('shop')->assertJsonPath('data.plan.status', 'ended');
    $shop->sell($product, '1', ['payments' => [['method' => 'cash', 'amount' => '102']]])->assertCreated();
    $shop->get('export?kind=products')->assertOk();
    $shop->post('products', ['name' => 'New', 'unit' => 'pc', 'sale_price' => '1'])->assertStatus(402)
        ->assertJsonPath('code', 'plan_limit')->assertJsonPath('details', ['what' => 'products', 'limit' => 1]);
    $shop->post('employees', ['name' => 'Ali', 'phone' => '01911111111', 'role' => 'cashier', 'password' => 'first-pass'])->assertStatus(402);
    $shop->post('import', ['kind' => 'products', 'check' => false, 'rows' => [['name' => 'Extra', 'unit' => 'pc', 'sale_price' => '5']]])->assertJsonPath('data.0.status', 'limit');

    // Taking one product off sale makes room, and putting it back needs room again.
    $shop->call('PATCH', "products/{$product['id']}", ['is_active' => false])->assertOk();
    $shop->product(['name' => 'New']);
    $shop->call('PATCH', "products/{$product['id']}", ['is_active' => true])->assertStatus(402);
});

test('BILL-3: a transfer gives time only after a person confirms the money, and only once', function () {
    $shop = shop();
    $admin = platformAdmin();
    $payment = transfer($shop)->assertCreated()->assertJsonPath('data.payment.status', 'waiting')->json('data.payment');
    $shop->get('shop')->assertJsonPath('data.plan.status', 'trial');

    $trialEnd = TenantContext::asPlatform(fn () => Subscription::find($shop->id)->trial_ends_at);
    $admin('POST', "payments/{$payment['id']}/review", ['received' => true])->assertOk()->assertJsonPath('data.status', 'paid');
    $admin('POST', "payments/{$payment['id']}/review", ['received' => true])->assertStatus(409);

    // Days left of the trial are kept.
    $current = $shop->get('billing')->assertJsonPath('data.current.status', 'active')->assertJsonPath('data.current.plan', 'starter')->json('data');
    expect($current['current']['ends_at'])->toStartWith($trialEnd->copy()->addMonthNoOverflow()->format('Y-m-d\TH:i'))
        ->and($current['invoices'][0])->toMatchArray(['status' => 'paid', 'amount' => '199.00', 'plan' => 'starter']);
    expect(collect($shop->get('notices')->json('data'))->pluck('kind'))->toContain('payment_received');
});

test('BILL-3: a refused transfer gives nothing, and one transaction ID cannot pay twice', function () {
    $shop = shop();
    $admin = platformAdmin();
    $payment = transfer($shop, ['transaction_id' => 'abc1234567', 'sender' => '+৮৮০১৭১১-১১১১১১'])->json('data.payment');
    transfer(shop(), ['transaction_id' => 'ABC1234567'])->assertStatus(409)->assertJsonPath('code', 'transaction_used');

    $admin('POST', "payments/{$payment['id']}/review", ['received' => false])->assertStatus(422);
    $admin('POST', "payments/{$payment['id']}/review", ['received' => false, 'note' => 'Not found'])->assertOk();
    $shop->get('shop')->assertJsonPath('data.plan.status', 'trial');
    $shop->get('billing')->assertJsonPath('data.invoices.0.status', 'void')->assertJsonPath('data.invoices.0.payment.note', 'Not found');
    // The shop may give the right number afterwards, also when the first try was refused by mistake.
    transfer($shop, ['transaction_id' => 'ABC1234567'])->assertCreated();
});

test('BILL-4: a renewal goes on from the old end, and another plan keeps the value of unused days', function () {
    $this->freezeSecond();
    $shop = shop();
    $now = now()->toImmutable();
    subscription($shop, ['trial_ends_at' => null, 'plan_id' => 'starter', 'monthly_price' => '199', 'paid_until' => $now->addDays(10)]);
    $quote = fn (array $data) => $shop->post('billing/quote', $data)->assertOk()->json('data');

    expect($quote(['plan' => 'starter', 'months' => 3]))->toMatchArray(['amount' => '597.00', 'until' => $now->addDays(10)->addMonthsNoOverflow(3)->toJSON()]);
    // Ten days of 199 are worth about five days of 399.
    expect($quote(['plan' => 'business', 'months' => 1]))->toMatchArray(['amount' => '399.00', 'carried_days' => 5]);

    // In the grace days the plan still works and the renewal has no gap. Later it starts today.
    $this->travelTo($now->addDays(12));
    $shop->get('shop')->assertJsonPath('data.plan.status', 'grace')->assertJsonPath('data.plan.id', 'starter');
    expect($quote(['plan' => 'starter', 'months' => 1])['from'])->toBe($now->addDays(10)->toJSON());
    $this->travelTo($now->addDays(30));
    $shop->get('shop')->assertJsonPath('data.plan.status', 'ended')->assertJsonPath('data.plan.id', 'free');
    expect($quote(['plan' => 'starter', 'months' => 1])['from'])->toBe($now->addDays(30)->toJSON());

    $shop->post('billing/quote', ['plan' => 'free', 'months' => 1])->assertStatus(422);
    $shop->post('billing/quote', ['plan' => 'starter', 'months' => 2])->assertStatus(422);
});

test('BILL-5: only the owner sees and pays the bill', function () {
    $shop = shop();
    $shop->as('manager')->get('billing')->assertForbidden();
    transfer($shop->as('cashier'))->assertForbidden();
    // Without a number or credentials nothing is offered.
    expect(shop()->get('billing')->json('data.gateways'))->not->toHaveKey('sslcommerz');
    $shop->post('billing/pay', ['plan' => 'starter', 'months' => 1, 'gateway' => 'sslcommerz'])->assertStatus(409)->assertJsonPath('code', 'gateway_not_ready');
});

test('BILL-6: a callback is never believed, the gateway\'s server is asked', function () {
    useSslCommerz();
    $shop = shop();
    $record = [];
    Http::fake([
        'sandbox.sslcommerz.com/gwprocess/*' => Http::response(['status' => 'SUCCESS', 'GatewayPageURL' => 'https://sandbox.sslcommerz.com/pay/1']),
        'sandbox.sslcommerz.com/validator/api/merchantTransIDvalidationAPI.php*' => function () use (&$record) {
            return Http::response(['APIConnect' => 'DONE', 'no_of_trans_found' => count($record), 'element' => $record]);
        },
    ]);
    Http::preventStrayRequests();
    $answer = $shop->post('billing/pay', ['plan' => 'business', 'months' => 1, 'gateway' => 'sslcommerz'])->assertCreated()->assertJsonPath('data.redirect', 'https://sandbox.sslcommerz.com/pay/1')->json('data');
    $payment = TenantContext::asPlatform(fn () => SubscriptionPayment::findOrFail($answer['payment']['id']));
    $call = fn (string $result, array $data = []) => $this->post("/api/v1/billing/sslcommerz/{$result}", $data + ['tran_id' => $payment->reference, 'status' => 'VALID', 'amount' => '399.00']);
    $status = fn () => TenantContext::asPlatform(fn () => $payment->fresh()->status);

    // Someone claims to have paid. The gateway knows nothing about it.
    $call('success')->assertRedirect(url("/plan?payment={$payment->id}"));
    expect($status())->toBe('started');

    // The real payment, reported twice and at the same moment asked for by the shop.
    $record = [['status' => 'VALID', 'tran_id' => $payment->reference, 'amount' => '399.00', 'currency' => 'BDT', 'bank_tran_id' => 'BANK1', 'risk_level' => '0', 'val_id' => 'v1']];
    $call('ipn')->assertOk();
    $call('success')->assertRedirect();
    $shop->post("billing/payments/{$payment->id}/check")->assertJsonPath('data.status', 'paid');
    $until = $shop->get('billing')->assertJsonPath('data.current.status', 'active')->json('data.current.ends_at');
    expect(Carbon::parse($until)->diffInDays(now()->addDays(14)->addMonthNoOverflow(), true))->toBeLessThan(0.01);

    $this->post('/api/v1/billing/sslcommerz/ipn', ['tran_id' => 'unknown'])->assertOk()->assertJsonPath('data.received', false);
    $this->post('/api/v1/billing/sslcommerz/ipn', ['tran_id' => ['x']])->assertOk();
});

test('BILL-6: a wrong amount or a risky card waits for a person', function (array $change, string $problem) {
    useSslCommerz();
    $shop = shop();
    $reference = '';
    Http::fake([
        '*/gwprocess/*' => Http::response(['status' => 'SUCCESS', 'GatewayPageURL' => 'https://sandbox.sslcommerz.com/pay/1']),
        '*/validator/*' => function () use (&$reference, $change) {
            return Http::response(['element' => [$change + ['status' => 'VALID', 'tran_id' => $reference, 'amount' => '399.00', 'currency' => 'BDT', 'bank_tran_id' => 'BANK2', 'risk_level' => '0']]]);
        },
    ]);
    $id = $shop->post('billing/pay', ['plan' => 'business', 'months' => 1, 'gateway' => 'sslcommerz'])->json('data.payment.id');
    $reference = TenantContext::asPlatform(fn () => SubscriptionPayment::findOrFail($id)->reference);
    $shop->post("billing/payments/{$id}/check")->assertJsonPath('data.status', 'waiting');
    $shop->get('shop')->assertJsonPath('data.plan.status', 'trial');
    platformAdmin()('GET', 'payments')->assertJsonPath('data.0.details.problem', $problem);
})->with([[['amount' => '10.00'], 'mismatch'], [['risk_level' => '1'], 'risk']]);

test('BILL-6: when the payment page does not open, no bill stays behind and no secret is shown', function () {
    useSslCommerz();
    Http::fake(['*' => Http::response(['status' => 'FAILED', 'failedreason' => 'Store Credential Error'])]);
    $shop = shop();
    $answer = $shop->post('billing/pay', ['plan' => 'starter', 'months' => 1, 'gateway' => 'sslcommerz'])->assertStatus(422)->assertJsonPath('code', 'gateway_unreachable');
    expect($answer->getContent())->not->toContain('hidden-word');
    $shop->get('billing')->assertJsonPath('data.invoices.0.status', 'void');
});

test('the front page reads the current prices without an account, and nothing about any shop', function () {
    shop();
    Plan::whereKey('starter')->update(['monthly_price' => '179']);
    PlatformSetting::write('support_phone', '01711000000');
    $answer = $this->getJson('/api/v1/plans')->assertOk()->assertJsonPath('data.plans.1.monthly_price', '179.00')->assertJsonPath('data.support_phone', '01711000000');
    expect(array_keys($answer->json('data')))->toBe(['plans', 'trial_days', 'support_phone', 'support_email', 'assistant']);
});
