<?php

use App\Models\PlatformAdmin;
use App\Models\PlatformSetting;
use App\Services\ShopBackup;
use App\Support\TenantContext;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;

test('ADM-1: a shop account can never open the platform panel, and staff can never open a shop', function () {
    $shop = shop();
    $checked = 0;
    foreach (Route::getRoutes() as $route) {
        if (str_starts_with($route->uri(), 'api/v1/admin/') && ! in_array($route->uri(), ['api/v1/admin/login', 'api/v1/admin/setup'], true)) {
            $path = preg_replace('/\{\w+\}/', $shop->id, $route->uri());
            $this->actingAs($shop->user)->json($route->methods()[0], "/{$path}")->assertUnauthorized();
            $checked++;
        }
    }
    expect($checked)->toBeGreaterThan(15);

    $this->app['auth']->forgetGuards();
    $admin = platformAdmin();
    $admin('GET', 'me')->assertOk();
    $this->app['auth']->guard('web')->forgetUser();
    $this->withHeader('X-Shop-Id', $shop->id)->getJson('/api/v1/products')->assertUnauthorized();
});

test('ADM-1: sign-in needs the right password and an account that is on', function () {
    PlatformAdmin::forceCreate(['name' => 'Staff', 'email' => 'me@example.test', 'password' => 'a-long-password', 'is_active' => true]);
    $from = ['Origin' => config('app.url')];
    $login = fn (string $password) => $this->postJson('/api/v1/admin/login', ['email' => 'ME@example.test', 'password' => $password], $from);
    $login('wrong-password')->assertStatus(422)->assertJsonPath('code', 'login_failed');
    $login('a-long-password')->assertOk();
    $this->getJson('/api/v1/admin/me', $from)->assertOk();
    PlatformAdmin::query()->update(['is_active' => false]);
    $this->app['auth']->forgetGuards();
    $this->getJson('/api/v1/admin/me', $from)->assertForbidden();
    $login('a-long-password')->assertStatus(422);
});

test('ADM-6: the one-time link makes the first account and nothing after it', function () {
    $file = tempnam(sys_get_temp_dir(), 'link');
    $this->artisan('dokanos:admin-link', compact('file'))->assertSuccessful();
    expect(fileperms($file) & 0777)->toBe(0600);
    [$page, $code] = explode('#', trim(file_get_contents($file)));
    expect($page)->toEndWith('/admin/setup');
    $from = ['Origin' => config('app.url')];
    $setup = fn (string $code, string $email = 'Me@example.test') => $this->postJson('/api/v1/admin/setup', compact('code', 'email') + ['name' => 'Shohag', 'password' => 'a-long-password'], $from);

    $setup('wrong')->assertStatus(422)->assertJsonPath('code', 'setup_invalid');
    $this->travel(73)->hours();
    $setup($code)->assertStatus(422);
    $this->artisan('dokanos:admin-link', compact('file'));
    $code = explode('#', trim(file_get_contents($file)))[1];
    $setup($code)->assertOk()->assertJsonPath('data.email', 'me@example.test');
    $this->getJson('/api/v1/admin/me', $from)->assertOk();
    $setup($code, 'other@example.test')->assertStatus(422);

    // The next deploy takes the used link away.
    $this->artisan('dokanos:admin-link', compact('file'))->assertSuccessful();
    expect(is_file($file))->toBeFalse()->and(PlatformAdmin::count())->toBe(1);
});

test('ADM-2: the panel shows shops as customers, never what they sell', function () {
    $shop = shop(['name' => 'Karim Fashion']);
    $shop->product(['name' => 'Secret Goods']);
    $shop->customer(['name' => 'Secret Buyer', 'opening_balance' => '98765.43']);
    $admin = platformAdmin();

    $admin('GET', 'shops?search=karim')->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.plan.status', 'trial')->assertJsonPath('data.0.owner.phone', $shop->user->phone);
    $detail = $admin('GET', "shops/{$shop->id}")->assertOk()->getContent();
    expect($detail)->not->toContain('Secret')->not->toContain('98765.43');
    $admin('GET', 'overview')->assertOk()->assertJsonPath('data.shops', 1)->assertJsonPath('data.standing.trial', 1)->assertJsonPath('data.income.monthly_value', '0.00');
    $admin('GET', 'health')->assertOk()->assertJsonPath('data.sms.connected', false)->assertJsonPath('data.daily_run_ok', false)->assertJsonPath('data.gateways', []);

    // Not even the database would show it.
    $counts = TenantContext::asPlatform(fn () => array_map(fn ($table) => DB::table($table)->count(), ['products', 'customers', 'ledger_entries', 'sales', 'audit_logs']));
    expect(array_sum($counts))->toBe(0);
});

test('ADM-3: free days, blocking and settings work and are written down', function () {
    $shop = shop();
    $admin = platformAdmin();
    $admin('POST', "shops/{$shop->id}/days", ['plan' => 'premium', 'days' => 30, 'reason' => 'Sorry for the trouble'])->assertOk()->assertJsonPath('data.plan.id', 'premium');
    $shop->get('shop')->assertJsonPath('data.plan.status', 'active');
    $admin('GET', 'overview')->assertJsonPath('data.standing.paying', 0)->assertJsonPath('data.standing.gifted', 1)->assertJsonPath('data.income.monthly_value', '0.00');

    $admin('POST', "shops/{$shop->id}/block", ['reason' => 'Fraud'])->assertOk();
    $shop->get('products')->assertForbidden()->assertJsonPath('code', 'shop_blocked');
    $admin('POST', "shops/{$shop->id}/unblock")->assertOk();
    $shop->get('products')->assertOk();

    $admin('PATCH', 'settings', ['bkash' => '+8801711111111', 'nagad' => null, 'support_phone' => '01811111111'])->assertOk()->assertJsonPath('data.bkash', '01711111111');
    $shop->get('billing')->assertJsonPath('data.gateways.transfer.numbers', ['bkash' => '01711111111']);
    $plan = ['name_bn' => 'স্টার্টার', 'name_en' => 'Starter', 'monthly_price' => '179', 'max_products' => 1000, 'max_staff' => null, 'monthly_sms' => 20, 'max_branches' => 2, 'monthly_questions' => 10];
    $admin('PATCH', 'plans/starter', $plan)->assertOk();
    $admin('PATCH', 'plans/free', $plan)->assertStatus(422);
    $shop->post('billing/quote', ['plan' => 'starter', 'months' => 1])->assertStatus(200)->assertJsonPath('data.amount', '179.00');

    $actions = collect($admin('GET', 'events')->json('data'))->pluck('action');
    expect($actions)->toContain('shop.days_given', 'shop.blocked', 'shop.unblocked', 'settings.updated', 'plan.updated');
});

test('ADM-4: a question reaches the platform and the answer reaches the shop', function () {
    $shop = shop();
    $cashier = $shop->as('cashier');
    $ticket = $cashier->post('support', ['subject' => 'Printer', 'body' => 'How do I print?'])->assertCreated()->json('data');
    $shop->as('manager')->get("support/{$ticket['id']}")->assertNotFound();

    $admin = platformAdmin();
    $admin('GET', 'tickets')->assertJsonPath('data.0.subject', 'Printer');
    $admin('POST', "tickets/{$ticket['id']}/messages", ['body' => 'Press print.'])->assertOk()->assertJsonPath('data.status', 'answered');
    $cashier->get("support/{$ticket['id']}")->assertJsonPath('data.messages.1.body', 'Press print.')->assertJsonPath('data.messages.1.from', 'platform');
    expect(collect($cashier->get('notices')->json('data'))->pluck('kind'))->toContain('support_reply');
    $admin('POST', "tickets/{$ticket['id']}/close")->assertOk();
    $shop->post("support/{$ticket['id']}/messages", ['body' => 'Still no'])->assertCreated()->assertJsonPath('data.status', 'open');
});

test('ADM-5: phone numbers in the settings can be left empty and cleared again', function () {
    $admin = platformAdmin();
    $admin('PATCH', 'settings', ['bkash' => '০১৮১২-৩৪৫৬৭৮', 'nagad' => null, 'support_phone' => null])->assertOk()->assertJsonPath('data.bkash', '01812345678');
    $admin('PATCH', 'settings', ['bkash' => null, 'nagad' => null, 'support_phone' => '01712345678'])->assertOk()->assertJsonPath('data.support_phone', '01712345678');
    shop()->get('billing')->assertJsonMissingPath('data.gateways.transfer');
    $admin('PATCH', 'settings', ['bkash' => null, 'nagad' => null, 'support_phone' => null])->assertOk()->assertJsonPath('data.support_phone', null);
    $admin('PATCH', 'settings', ['bkash' => null, 'nagad' => null, 'support_phone' => null, 'support_email' => 'not an address'])->assertStatus(422);
    $admin('PATCH', 'settings', ['bkash' => null, 'nagad' => null, 'support_phone' => null, 'support_email' => 'help@example.test'])->assertOk();
    $this->getJson('/api/v1/plans')->assertJsonPath('data.support_email', 'help@example.test');
});

/** A paid bill as BillingService leaves it. */
function paidBill(Shop $shop, string $plan, string $price, string $paidAt, ?string $until = null): void
{
    TenantContext::asPlatform(function () use ($shop, $plan, $price, $paidAt, $until) {
        DB::table('subscription_invoices')->insert([
            'id' => (string) Str::uuid7(), 'tenant_id' => $shop->id, 'number' => 'T-'.Str::random(8), 'plan_id' => $plan, 'months' => 1, 'monthly_price' => $price, 'amount' => $price,
            'status' => 'paid', 'paid_at' => $paidAt, 'created_at' => $paidAt, 'updated_at' => $paidAt,
        ]);
        if ($until) {
            DB::table('subscriptions')->where('tenant_id', $shop->id)->update(['plan_id' => $plan, 'monthly_price' => $price, 'paid_until' => $until]);
        }
    });
}

test('ADM-7: income is compared with the same days of last month, in Bangladesh time', function () {
    $this->travelTo('2027-02-10 06:00:00');
    [$a, $b] = [shop(), shop()];
    paidBill($a, 'starter', '199.00', '2027-01-31 18:30:00+00', '2027-03-01 00:00:00+00'); // Already 1 February in Dhaka.
    paidBill($b, 'premium', '699.00', '2027-02-05 06:00:00+00', '2027-03-05 00:00:00+00');
    paidBill($a, 'starter', '199.00', '2027-01-09 06:00:00+00');
    paidBill($a, 'starter', '199.00', '2027-01-20 06:00:00+00'); // Later in the month than today, so not compared.

    $income = platformAdmin()('GET', 'overview')->assertOk()->json('data.income');
    expect($income)->toMatchArray(['this_month' => '898.00', 'last_month_so_far' => '199.00', 'monthly_value' => '898.00'])
        ->and($income['months'])->toHaveCount(12)
        ->and($income['months'][11])->toBe(['month' => '2027-02', 'amount' => '898.00', 'bills' => 2])
        ->and($income['months'][10]['amount'])->toBe('398.00')->and($income['months'][0])->toBe(['month' => '2026-03', 'amount' => '0.00', 'bills' => 0])
        ->and(array_column($income['plans'], 'shops', 'id'))->toBe(['starter' => 1, 'business' => 0, 'premium' => 1]);
});

test('ADM-8: shops that need a talk are listed once, the most urgent first', function () {
    $this->travelTo('2027-02-10 06:00:00');
    $names = ['fine', 'quiet', 'left', 'trial', 'ending', 'grace', 'blocked'];
    $shops = array_combine($names, array_map(fn ($name) => shop(['name' => $name]), $names));
    $set = function (string $name, array $plan, string $used = '2027-02-10') use ($shops) {
        TenantContext::asPlatform(fn () => DB::table('subscriptions')->where('tenant_id', $shops[$name]->id)->update($plan));
        DB::table('tenants')->where('id', $shops[$name]->id)->update(['last_used_on' => $used]);
    };
    $over = ['trial_ends_at' => '2027-01-20 00:00:00+00'];
    $set('fine', $over);
    $set('quiet', $over, '2027-02-03');
    $set('left', $over, '2027-01-01');
    $set('trial', ['trial_ends_at' => '2027-02-12 00:00:00+00'], '2027-02-02');
    $set('ending', $over + ['paid_until' => '2027-02-15 00:00:00+00', 'plan_id' => 'starter', 'monthly_price' => 199]);
    $set('grace', $over + ['paid_until' => '2027-02-08 20:00:00+00', 'plan_id' => 'starter', 'monthly_price' => 199]);
    $set('blocked', $over, '2027-02-03');
    DB::table('tenants')->where('id', $shops['blocked']->id)->update(['blocked_at' => now()]);

    $admin = platformAdmin();
    $list = collect($admin('GET', 'shops?filter=care')->assertOk()->assertJsonPath('meta.total', 4)->json('data'));
    expect($list->map(fn ($shop) => [$shop['name'], $shop['care']['reason'], $shop['care']['date']])->all())->toBe([
        ['grace', 'grace', '2027-02-09'], ['ending', 'plan_ending', '2027-02-15'], ['trial', 'trial_ending', '2027-02-12'], ['quiet', 'quiet', '2027-02-03'],
    ]);
    $admin('GET', 'shops?filter=care&search=quiet')->assertJsonPath('meta.total', 1);
    $admin('GET', 'shops')->assertJsonPath('data.0.care', null);

    // Everyone stands in one place, and a blocked shop is also counted apart.
    $view = $admin('GET', 'overview')->json('data');
    expect($view['standing'])->toBe(['paying' => 1, 'gifted' => 0, 'trial' => 1, 'grace' => 1, 'free' => 4, 'blocked' => 1])->and($view['shops'])->toBe(7)
        ->and($view['trials'])->toBe(['days' => 90, 'ended' => 6, 'bought' => 0]);
});

test('ADM-9: a shop counts once on each day it is used, also after it opened new books', function () {
    $this->travelTo('2027-02-09 06:00:00');
    $shop = shop();
    $shop->get('products')->assertOk();
    $shop->get('products')->assertOk();
    $this->travelTo('2027-02-09 19:00:00'); // 1 at night on the 10th in Dhaka.
    $shop->get('products')->assertOk();
    $books = $shop->post('shop/reset', ['password' => 'secret-pass'])->json('data.id');
    (new Shop($books, $shop->user))->get('products')->assertOk();
    $idle = shop();

    $admin = platformAdmin();
    $growth = $admin('GET', 'overview?days=30')->assertOk()->json('data.growth');
    expect(array_slice($growth['daily'], -3))->toBe([
        ['date' => '2027-02-08', 'new' => 0, 'used' => null], ['date' => '2027-02-09', 'new' => 1, 'used' => 1], ['date' => '2027-02-10', 'new' => 1, 'used' => 1],
    ])->and($growth['daily'])->toHaveCount(30)->and($growth['new'])->toBe(2)->and($growth['counted_since'])->toBe('2027-02-09');
    $admin('GET', 'overview?days=7')->assertStatus(422);
    $admin('GET', "shops/{$books}")->assertJsonPath('data.days_used', ['2027-02-09', '2027-02-10']);
    // Starting again does not make it a new shop.
    $admin('GET', 'shops')->assertJsonPath('data.*.id', [$idle->id, $books])->assertJsonPath('data.1.created_at', '2027-02-09T06:00:00.000000Z');
    $admin('GET', "shops/{$idle->id}")->assertJsonPath('data.days_used', []);
    $admin('GET', 'waiting')->assertExactJson(['data' => ['payments' => 0, 'tickets' => 0]]);
});

/** How many rows each shop table holds for the given books, whatever the row security says. */
function rowsOf(array $books): array
{
    $rows = [];
    foreach ([...ShopBackup::TABLES, ...ShopBackup::LEFT_OUT] as $table) {
        foreach ($books as $id) {
            $rows[$table] = ($rows[$table] ?? 0) + TenantContext::asPlatform(fn () => TenantContext::within($id, fn () => DB::table($table)->where('tenant_id', $id)->count()));
        }
    }

    return array_filter($rows);
}

test('ADM-10: a blocked shop can be erased for good, with its closed books, and no other shop loses anything', function () {
    PlatformSetting::write('transfer_numbers', ['bkash' => '01700000000', 'nagad' => null]);
    $trade = function (Shop $shop, string $transaction) {
        $rice = $shop->product();
        $shop->sell($rice, '2', ['customer_id' => $shop->customer()['id']])->assertCreated();
        $shop->post('support', ['subject' => 'Printer', 'body' => 'Help'])->assertCreated();

        return $shop->post('billing/pay', ['plan' => 'starter', 'months' => 1, 'gateway' => 'transfer', 'channel' => 'bkash', 'sender' => '01711111111', 'transaction_id' => $transaction])->assertCreated()->json('data.payment.id');
    };
    $shop = shop(['name' => 'Karim Store', 'phone' => '01710000000', 'address' => 'Mirpur']);
    $staff = $shop->as('cashier');
    DB::table('users')->where('id', $staff->user->id)->update(['managed_by' => $shop->id]);
    $payment = $trade($shop, 'ERASE12345');
    $admin = platformAdmin();
    $admin('POST', "payments/{$payment}/review", ['received' => true])->assertOk();
    $new = new Shop($shop->post('shop/reset', ['password' => 'secret-pass'])->assertSuccessful()->json('data.id'), $shop->user);
    $new->sell($new->product(), '1', ['payments' => [['method' => 'cash', 'amount' => '102']]])->assertCreated();
    $other = shop(['name' => 'Karim Store']);
    $trade($other, 'OTHER12345');
    $kept = rowsOf([$other->id]);

    $income = $admin('GET', 'overview')->json('data.income.this_month');
    $erase = fn (array $data = []) => $admin('POST', "shops/{$new->id}/erase", $data + ['name' => 'Karim Store', 'reason' => 'Asked by the owner', 'password' => 'a-long-password']);
    $erase()->assertStatus(409)->assertJsonPath('code', 'shop_not_blocked');
    $admin('POST', "shops/{$new->id}/block", ['reason' => 'Leaving'])->assertOk();
    $erase(['password' => 'wrong'])->assertStatus(422)->assertJsonPath('code', 'password_wrong');
    $erase(['name' => 'Karim'])->assertStatus(422)->assertJsonPath('code', 'shop_name_differs');
    $erase(['reason' => ''])->assertStatus(422);
    $admin('POST', "shops/{$shop->id}/erase", ['name' => 'Karim Store', 'reason' => 'Closed books', 'password' => 'a-long-password'])->assertNotFound();
    expect(rowsOf([$shop->id, $new->id]))->toHaveKeys(['sales', 'ledger_entries', 'audit_logs', 'support_messages', 'subscriptions']);

    $this->travel(6)->minutes(); // Five tries in five minutes.
    $erase()->assertNoContent();

    // Only our own bill and log are left, and they do not say who sent the money.
    $left = rowsOf([$shop->id, $new->id]);
    expect(array_keys($left))->toEqualCanonicalizing(['subscription_invoices', 'subscription_payments', 'platform_events'])->and($left['subscription_payments'])->toBe(1);
    $bill = TenantContext::asPlatform(fn () => DB::table('subscription_payments')->where('transaction_id', 'ERASE12345')->first());
    expect($bill->sender)->toBeNull()->and($bill->status)->toBe('paid');
    foreach (DB::table('tenants')->whereIn('id', [$shop->id, $new->id])->get() as $row) {
        expect([$row->name, $row->phone, $row->address, $row->blocked_reason])->toBe(['মুছে ফেলা দোকান', null, null, null])->and($row->erased_at)->not->toBeNull();
    }
    expect(rowsOf([$other->id]))->toBe($kept);
    $other->assertBooksAgree();

    // The panel no longer opens it, and remembers who erased what.
    $admin('GET', "shops/{$new->id}")->assertNotFound();
    $admin('POST', "shops/{$new->id}/unblock")->assertNotFound();
    $erase()->assertNotFound();
    $admin('GET', 'shops')->assertJsonPath('data.*.id', [$other->id]);
    $admin('GET', 'events')->assertJsonPath('data.0.action', 'shop.erased')->assertJsonPath('data.0.shop', null)
        ->assertJsonPath('data.0.data.name', 'Karim Store')->assertJsonPath('data.0.data.reason', 'Asked by the owner')->assertJsonPath('data.0.data.sales', 2);
    $admin('GET', 'overview')->assertOk()->assertJsonPath('data.income.this_month', $income)->assertJsonPath('data.shops', 1);
    expect(collect($admin('GET', 'payments?status=paid')->assertOk()->json('data'))->firstWhere('transaction_id', 'ERASE12345')['shop'])->toBeNull();

    // The people keep their accounts. A new shop of the same owner gets no second free trial, and the transfer cannot pay again.
    $new->get('products')->assertForbidden();
    $this->app['auth']->forgetGuards();
    expect($this->actingAs($staff->user->fresh(), 'web')->getJson('/api/v1/auth/me')->assertOk()->json('data.shops'))->toBe([]);
    $again = shop([], $shop->user);
    $again->get('shop')->assertJsonPath('data.plan.status', 'free');
    $again->post('billing/pay', ['plan' => 'starter', 'months' => 1, 'gateway' => 'transfer', 'channel' => 'bkash', 'sender' => '01711111111', 'transaction_id' => 'ERASE12345'])->assertJsonPath('code', 'transaction_used');
});

test('ADM-10: a payment that waits for us stops the erasing', function () {
    PlatformSetting::write('transfer_numbers', ['bkash' => '01700000000', 'nagad' => null]);
    $shop = shop();
    $payment = $shop->post('billing/pay', ['plan' => 'starter', 'months' => 1, 'gateway' => 'transfer', 'channel' => 'bkash', 'sender' => '01711111111', 'transaction_id' => 'WAIT123456'])->json('data.payment.id');
    $admin = platformAdmin();
    $admin('POST', "shops/{$shop->id}/block", ['reason' => 'Leaving'])->assertOk();
    $erase = fn () => $admin('POST', "shops/{$shop->id}/erase", ['name' => 'Rahman Store', 'reason' => 'Test', 'password' => 'a-long-password']);
    $erase()->assertStatus(409)->assertJsonPath('code', 'payment_open');
    $admin('POST', "payments/{$payment}/review", ['received' => false, 'note' => 'Not found'])->assertOk();
    $erase()->assertNoContent();
    expect(array_keys(rowsOf([$shop->id])))->toBe(['platform_events']);
});

test('ADM-10: outside of it no record of a shop can be removed, and the platform log never', function () {
    $shop = shop();
    $shop->sell($shop->product(), '1', ['payments' => [['method' => 'cash', 'amount' => '102']]])->assertCreated();
    $admin = platformAdmin();
    $admin('POST', "shops/{$shop->id}/days", ['plan' => 'starter', 'days' => 5, 'reason' => 'Gift'])->assertOk();
    $delete = fn (string $table) => fn () => $shop->inside(fn () => TenantContext::asPlatform(fn () => DB::transaction(fn () => DB::table($table)->where('tenant_id', $shop->id)->delete())));
    expect($delete('ledger_entries'))->toThrow(QueryException::class, 'append-only');
    DB::select("SELECT set_config('app.erase_shop', ?, true)", [(string) Str::uuid()]);
    expect($delete('ledger_entries'))->toThrow(QueryException::class, 'append-only');
    DB::select("SELECT set_config('app.erase_shop', ?, true)", [$shop->id]);
    expect($delete('platform_events'))->toThrow(QueryException::class, 'append-only');
    expect(fn () => $shop->inside(fn () => DB::transaction(fn () => DB::table('ledger_entries')->update(['debit' => 1]))))->toThrow(QueryException::class, 'append-only');
});

test('ADM-11: one change reaches all chosen shops, and those that cannot take it are named', function () {
    [$trial, $paid, $ended, $blocked] = array_map(fn ($name) => shop(['name' => $name]), ['Trial', 'Paid', 'Ended', 'Blocked']);
    $over = ['trial_ends_at' => now()->subDays(40)];
    $set = fn (Shop $shop, array $plan) => TenantContext::asPlatform(fn () => DB::table('subscriptions')->where('tenant_id', $shop->id)->update($plan));
    $set($paid, $over + ['plan_id' => 'starter', 'monthly_price' => 199, 'paid_until' => '2099-01-01 00:00:00+00']);
    $set($ended, $over);
    $until = fn (Shop $shop) => TenantContext::asPlatform(fn () => DB::table('subscriptions')->where('tenant_id', $shop->id)->first());
    $trialEnd = $until($trial)->trial_ends_at;
    $admin = platformAdmin();
    $bulk = fn (array $shops, array $data) => $admin('POST', 'shops/bulk', $data + ['client_id' => (string) Str::uuid(), 'shops' => array_map(fn (Shop $s) => $s->id, $shops)]);
    $admin('POST', "shops/{$blocked->id}/block", ['reason' => 'Old'])->assertOk();

    // On each shop's own plan. Asking again with the same ID gives nothing twice.
    $days = ['action' => 'days', 'days' => 10, 'reason' => 'Eid', 'client_id' => (string) Str::uuid()];
    foreach ([1, 2] as $try) {
        $bulk([$trial, $paid, $ended], $days)->assertOk()->assertJsonPath('data.done', 2)->assertJsonPath('data.skipped', [['id' => $ended->id, 'name' => 'Ended', 'code' => 'no_plan_running']]);
    }
    expect(substr($until($paid)->paid_until, 0, 10))->toBe('2099-01-11')->and($until($paid)->plan_id)->toBe('starter')->and($until($paid)->monthly_price)->toBe('199.00')
        ->and(Carbon\Carbon::parse($trialEnd)->addDays(10)->equalTo($until($trial)->paid_until))->toBeTrue()->and($until($ended)->paid_until)->toBeNull();
    // A plan that was paid for is never swapped.
    $bulk([$paid, $ended], ['action' => 'days', 'days' => 5, 'plan' => 'premium', 'reason' => 'Gift'])->assertJsonPath('data.done', 1)->assertJsonPath('data.skipped.0.code', 'other_plan_running');
    expect($until($paid)->plan_id)->toBe('starter')->and($until($ended)->plan_id)->toBe('premium');

    $bulk([$trial, $blocked], ['action' => 'block', 'reason' => 'Check'])->assertJsonPath('data.done', 1)->assertJsonPath('data.skipped.0.code', 'already_blocked');
    $trial->get('products')->assertForbidden();
    $admin('GET', "shops/{$blocked->id}")->assertJsonPath('data.blocked_reason', 'Old');
    $bulk([$trial, $blocked, $paid], ['action' => 'unblock'])->assertJsonPath('data.done', 2)->assertJsonPath('data.skipped.0.code', 'already_open');
    $trial->get('products')->assertOk();

    // Each shop has its own line in the log.
    expect(collect($admin('GET', 'events')->json('data'))->where('action', 'shop.days_given'))->toHaveCount(3);
    $bulk([$trial], ['action' => 'erase', 'reason' => 'x'])->assertStatus(422);
    $bulk([$trial], ['action' => 'days', 'days' => 10])->assertStatus(422);
    $bulk([], ['action' => 'unblock'])->assertStatus(422);
});
