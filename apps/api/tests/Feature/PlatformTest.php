<?php

use App\Models\PlatformAdmin;
use App\Support\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;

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
    $admin('GET', 'overview')->assertOk()->assertJsonPath('data.shops', 1)->assertJsonPath('data.on_trial', 1)->assertJsonPath('data.monthly_value', '0.00');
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
    $admin('GET', 'overview')->assertJsonPath('data.paying', 0);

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
});
