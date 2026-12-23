<?php

use App\Console\Commands\DemoShop;
use App\Models\PlatformSetting;
use App\Models\Tenant;
use App\Models\User;
use App\Services\ShopBackup;
use App\Support\TenantContext;
use Carbon\CarbonImmutable;
use Illuminate\Database\QueryException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** The same person in the books that opened. */
function reset_shop(Shop $shop): Shop
{
    return new Shop($shop->post('shop/reset', ['password' => 'secret-pass'])->assertOk()->json('data.id'), $shop->user);
}

function backup_of(Shop $shop): string
{
    $path = tempnam(sys_get_temp_dir(), 'test-backup-');
    copy($shop->get('shop/backup')->assertOk()->baseResponse->getFile()->getPathname(), $path);

    return $path;
}

function restore_into(Shop $shop, string $path, string $password = 'secret-pass')
{
    return $shop->post('shop/restore', ['password' => $password, 'file' => new UploadedFile($path, 'backup.json.gz', 'application/gzip', null, true)]);
}

/** The figures a shopkeeper would compare. IDs are left out, because a restored shop has its own. */
function figures(Shop $shop): array
{
    $range = 'from='.now('Asia/Dhaka')->subDays(60)->toDateString().'&to='.now('Asia/Dhaka')->toDateString();
    $plain = fn ($value) => json_decode(preg_replace('/"[0-9a-f]{8}-[0-9a-f-]{27}"/', '"id"', json_encode($value)), true);
    $sales = $shop->get('sales')->assertOk()->json('data');

    return $plain([
        $shop->get('dashboard')->assertOk()->json('data'),
        $shop->get("reports/profit-loss?{$range}")->assertOk()->json('data'),
        ...array_map(fn ($list) => $shop->get($list)->assertOk()->json('data'), ['products', 'customers', 'suppliers', 'purchases', 'expenses', 'quotes', 'transfers', 'deliveries', 'settlements', 'branches', 'payroll', 'lots?days=3650', 'cashbook']),
        ...array_map(fn ($sale) => $shop->get("sales/{$sale['id']}")->assertOk()->json('data'), $sales),
    ]);
}

test('BOOKS-1: starting again gives an empty shop and erases nothing', function () {
    $shop = shop(['opening_cash' => '500']);
    $rice = $shop->product();
    $shop->sell($rice, '1', ['payments' => [['method' => 'cash', 'amount' => '102']]])->assertCreated();
    $shop->customer(['opening_balance' => '900']);
    $before = figures($shop);

    $shop->post('shop/reset', ['password' => 'wrong'])->assertStatus(422)->assertJsonPath('code', 'password_wrong');
    $shop->post('shop/reset')->assertStatus(422);
    $shop->get('products')->assertOk()->assertJsonPath('meta.total', 1);

    $fresh = reset_shop($shop);
    foreach (['products', 'customers', 'suppliers', 'sales', 'purchases', 'expenses'] as $list) {
        $fresh->get($list)->assertOk()->assertJsonPath('meta.total', 0);
    }
    expect($fresh->position())->toMatchArray(['receivable' => '0.00', 'stock_value' => '0.00'])
        ->and($fresh->get('shop')->json('data.name'))->toBe('Rahman Store');
    $fresh->sell($fresh->product(), '1', ['payments' => [['method' => 'cash', 'amount' => '102']]])->assertCreated()->assertJsonPath('data.number', 'S-00001');
    $fresh->assertBooksAgree();

    // One shop in the list, and the closed books take no more requests. A second tap changes nothing.
    $me = (new Shop($fresh->id, $fresh->user->fresh()))->get('auth/me')->assertOk()->json('data.shops');
    expect($me)->toHaveCount(1)->and($me[0])->toMatchArray(['id' => $fresh->id, 'earlier' => [$shop->id]]);
    $shop->get('products')->assertStatus(409)->assertJsonPath('code', 'shop_replaced')->assertJsonPath('details.shop', $fresh->id);
    $shop->post('shop/reset', ['password' => 'secret-pass'])->assertStatus(409);

    // Everything is still there, and comes back whole.
    $fresh->get('shop/books')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.sales', 1)->assertJsonPath('data.0.customers', 1);
    $fresh->post("shop/books/{$shop->id}/open", ['password' => 'wrong'])->assertStatus(422);
    $fresh->post("shop/books/{$shop->id}/open", ['password' => 'secret-pass'])->assertOk()->assertJsonPath('data.id', $shop->id);
    expect(figures($shop))->toEqual($before);
    $shop->get('shop/books')->assertJsonPath('data.0.id', $fresh->id);
    $shop->post('shop/books/'.$shop->id.'/open', ['password' => 'secret-pass'])->assertNotFound();
    $shop->assertBooksAgree();
});

test('BOOKS-1: only the owner may take a backup, restore or start again', function () {
    $shop = shop();
    foreach (['manager', 'cashier', 'accountant'] as $role) {
        $person = $shop->as($role);
        $person->get('shop/backup')->assertForbidden();
        $person->get('shop/books')->assertForbidden();
        $person->post('shop/reset', ['password' => 'secret-pass'])->assertForbidden();
        $person->post('shop/restore', ['password' => 'secret-pass'])->assertForbidden();
    }
});

test('BOOKS-2: branches, staff, plan, bills and support talks go along', function () {
    $shop = shop();
    $mirpur = $shop->branch('Mirpur');
    $member = $shop->post('employees', ['name' => 'Ali', 'phone' => '01911111119', 'role' => 'cashier', 'password' => 'first-pass', 'branch_id' => $mirpur])->assertCreated()->json('data');
    $gone = $shop->as('manager');
    PlatformSetting::write('transfer_numbers', ['bkash' => '01700000000']);
    $shop->post('billing/pay', ['plan' => 'premium', 'months' => 1, 'gateway' => 'transfer', 'channel' => 'bkash', 'sender' => '01711111111', 'transaction_id' => 'ABC1234567'])->assertCreated();
    $ticket = $shop->post('support', ['subject' => 'Help', 'body' => 'x'])->assertCreated()->json('data.id');
    $bills = $shop->get('billing')->json('data');

    $fresh = reset_shop($shop);
    expect(array_column($fresh->get('branches')->json('data'), 'name'))->toContain('Mirpur')->toHaveCount(2);
    $staff = collect($fresh->get('employees')->json('data'))->firstWhere('name', 'Ali');
    expect($staff)->toMatchArray(['role' => 'cashier', 'is_active' => true, 'can_reset_password' => true])
        ->and($staff['branch']['name'])->toBe('Mirpur')->and($staff['branch']['id'])->not->toBe($mirpur);
    $fresh->get("support/{$ticket}")->assertOk()->assertJsonPath('data.messages.0.body', 'x');
    expect($fresh->get('billing')->json('data.invoices'))->toEqual($bills['invoices'])->and($fresh->get('shop')->json('data.plan.status'))->toBe('trial');

    // Money confirmed after the change reaches the open books.
    $admin = platformAdmin();
    $admin('POST', 'payments/'.$admin('GET', 'payments')->json('data.0.id').'/review', ['received' => true])->assertOk();
    $admin('GET', 'shops')->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.id', $fresh->id)->assertJsonPath('data.0.plan.id', 'premium');
    $admin('GET', 'overview')->assertJsonPath('data.shops', 1)->assertJsonPath('data.new_this_month', 1);

    // Someone let go afterwards stays out when the old books open again.
    $id = collect($fresh->get('employees')->json('data'))->firstWhere('name', 'Manager')['id'];
    $fresh->call('PATCH', "employees/{$id}", ['is_active' => false])->assertOk();
    $fresh->post("shop/books/{$shop->id}/open", ['password' => 'secret-pass'])->assertOk();
    (new Shop($shop->id, $gone->user))->get('products')->assertForbidden();
    expect($shop->get('shop')->json('data.plan'))->toMatchArray(['id' => 'premium', 'status' => 'active']);
    expect(collect($shop->get('employees')->json('data'))->firstWhere('name', 'Ali')['branch']['id'])->toBe($mirpur);
});

test('BOOKS-2: support messages still cannot be edited', function () {
    $shop = shop();
    $shop->post('support', ['subject' => 'Help', 'body' => 'x'])->assertCreated();
    foreach ([fn () => DB::table('support_messages')->update(['body' => 'y']), fn () => DB::table('support_messages')->delete()] as $change) {
        expect(fn () => $shop->inside(fn () => DB::transaction($change)))->toThrow(QueryException::class, 'append-only');
    }
});

test('BOOKS-3: starting again gives back no used SMS or questions, and VAT numbers go on', function () {
    $this->travelTo(CarbonImmutable::parse('2026-08-10 11:00', 'Asia/Dhaka'));
    $shop = shop();
    $shop->call('PATCH', 'shop', ['vat_rate' => '15', 'vat_number' => '000123456-0101'])->assertOk();
    $cash = ['payments' => [['method' => 'cash', 'amount' => '102']]];
    $shop->sell($shop->product(), '1', $cash)->assertCreated()->assertJsonPath('data.vat_invoice_number', '2026-27-00001');
    $shop->inside(function () use ($shop) {
        $common = ['tenant_id' => $shop->id, 'user_id' => $shop->user->id, 'created_at' => now()];
        DB::table('sms_messages')->insert($common + ['id' => (string) Str::uuid7(), 'phone' => '01700000000', 'purpose' => 'due', 'parts' => 3, 'status' => 'sent', 'provider' => 'log']);
        DB::table('assistant_questions')->insert($common + ['id' => (string) Str::uuid7(), 'conversation_id' => (string) Str::uuid(), 'question' => 'x', 'status' => 'answered']);
    });
    $fresh = reset_shop($shop);
    $usage = $fresh->get('billing')->json('data.usage');
    expect($usage)->toMatchArray(['sms' => 3, 'questions' => 1, 'products' => 0]);
    $fresh->sell($fresh->product(), '1', $cash)->assertCreated()->assertJsonPath('data.vat_invoice_number', '2026-27-00002')->assertJsonPath('data.number', 'S-00001');
    $fresh->post("shop/books/{$shop->id}/open", ['password' => 'secret-pass'])->assertOk();
    $shop->sell($shop->product(['name' => 'Oil']), '1', $cash)->assertCreated()->assertJsonPath('data.vat_invoice_number', '2026-27-00003');
});

test('BOOKS-4: a sale made without internet before the change still reaches the old books', function () {
    $shop = shop();
    $rice = $shop->product();
    $cashier = $shop->as('cashier');
    $fresh = reset_shop($shop);
    $sale = ['payments' => [['method' => 'cash', 'amount' => '102']]];
    $cashier->sell($rice, '1', $sale)->assertStatus(409)->assertJsonPath('code', 'shop_replaced');
    $cashier->sell($rice, '1', $sale + ['offline' => true, 'sold_at' => now()->subHour()->toJSON()])->assertCreated();
    $fresh->get('sales')->assertJsonPath('meta.total', 0);
    $fresh->get('shop/books')->assertJsonPath('data.0.sales', 1);

    // A stranger, or someone who no longer works here, gets nothing.
    $fresh->inside(fn () => DB::table('tenant_user_memberships')->where('user_id', $cashier->user->id)->update(['is_active' => false]));
    $cashier->sell($rice, '1', $sale + ['offline' => true, 'sold_at' => now()->toJSON()])->assertForbidden();
    (new Shop($shop->id, shop()->user))->get('products')->assertForbidden()->assertJsonPath('code', 'shop_not_available');
});

test('BACKUP-1: every table of a shop is in the backup or left out on purpose', function () {
    $tables = array_column(DB::select("SELECT table_name FROM information_schema.columns WHERE column_name = 'tenant_id' AND table_schema = 'public'"), 'table_name');
    expect($tables)->toEqualCanonicalizing([...ShopBackup::TABLES, ...ShopBackup::LEFT_OUT]);
});

test('BACKUP-2: a full shop comes back with every figure, in new books', function () {
    $user = User::create(['name' => 'Owner', 'phone' => '01799999901', 'password' => 'secret-pass']);
    app(DemoShop::class)->fill($user);
    app(TenantContext::class)->leave();
    Auth::forgetGuards();
    $id = test()->actingAs($user->fresh(), 'web')->getJson('/api/v1/auth/me')->json('data.shops.0.id');
    $shop = new Shop($id, $user->fresh());
    $shop->inside(fn () => TenantContext::asPlatform(fn () => DB::table('subscriptions')->update(['trial_ends_at' => now()->addDays(5)])));
    $branch = $shop->branch();
    $lines = $shop->get('products?sort=popular')->json('data');
    $shop->post('transfers', ['client_id' => (string) Str::uuid(), 'to_branch_id' => $branch, 'items' => [['variant_id' => $lines[0]['id'], 'quantity' => '1']]])->assertCreated();
    // Lines of one bill are made within a millisecond, and must keep their order.
    $bill = $shop->post('sales', ['client_id' => (string) Str::uuid(), 'items' => array_map(fn ($p) => ['variant_id' => $p['id'], 'quantity' => '1', 'unit_price' => $p['sale_price']], array_slice($lines, 0, 8)),
        'payments' => [['method' => 'cash', 'amount' => '99999']]])->assertCreated()->json('data');
    $shop->post("sales/{$bill['id']}/returns", ['client_id' => (string) Str::uuid(), 'settle' => 'refund', 'method' => 'cash', 'restock' => true, 'reason' => 'Torn',
        'items' => [['sale_item_id' => $bill['items'][0]['id'], 'quantity' => '1']]])->assertCreated();
    $shop->sell($lines[1], '1', ['payments' => [['method' => 'cash', 'amount' => $lines[1]['sale_price']]]])->assertCreated();
    $shop->post('sales/'.$shop->get('sales')->json('data.0.id').'/reverse', ['reason' => 'x', 'client_id' => (string) Str::uuid()])->assertSuccessful();

    $path = backup_of($shop);
    $before = figures($shop);
    $rows = fn (string $books) => TenantContext::within($books, fn () => array_combine(ShopBackup::TABLES, array_map(fn ($t) => DB::table($t)->where('tenant_id', $books)->count(), ShopBackup::TABLES)));
    $counted = $rows($shop->id);

    $back = new Shop(restore_into($shop, $path)->assertOk()->json('data.id'), $shop->user);
    expect($back->id)->not->toBe($shop->id)->and(figures($back))->toEqual($before);
    $back->assertBooksAgree();
    // The note about taking the backup came after it, and the note about the restore is new.
    expect($rows($back->id))->toBe($counted)->and($rows($shop->id))->toBe($counted);

    // No record points back at the old books.
    $ids = fn (string $books) => TenantContext::within($books, fn () => array_merge(...array_map(fn ($t) => $t === 'document_counters' ? [] : DB::table($t)->where('tenant_id', $books)->pluck('id')->all(), ShopBackup::TABLES)));
    $old = array_flip($ids($shop->id));
    $text = TenantContext::within($back->id, fn () => implode("\n", array_map(fn ($t) => DB::table($t)->where('tenant_id', $back->id)->get()->map(fn ($row) => json_encode(collect($row)->except('client_id')))->implode("\n"), ShopBackup::TABLES)));
    preg_match_all('/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/', $text, $found);
    expect(array_values(array_filter(array_unique($found[0]), fn ($id) => isset($old[$id]))))->toBe([]);

    // The shop goes on working from there, and the same file can be used again.
    $back->sell($back->get('products?sort=popular')->json('data.0'), '1', ['payments' => [['method' => 'cash', 'amount' => '9999']]])->assertCreated();
    $back->assertBooksAgree();
    restore_into($back, $path)->assertOk();
});

test('BACKUP-3: another owner can bring the file into their own shop, and nobody gains access by it', function () {
    $shop = shop(['name' => 'Karim Fashion']);
    $rice = $shop->product();
    $cashier = $shop->as('cashier');
    $cashier->sell($rice, '1', ['payments' => [['method' => 'cash', 'amount' => '102']]])->assertCreated();
    $path = backup_of($shop);

    $mine = shop();
    restore_into($mine, $path, 'wrong')->assertStatus(422)->assertJsonPath('code', 'password_wrong');
    $mine = new Shop(restore_into($mine, $path)->assertOk()->json('data.id'), $mine->user);
    $mine->get('shop')->assertJsonPath('data.name', 'Karim Fashion');
    $mine->get('sales')->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.cashier', 'Owner');
    $mine->get('employees')->assertJsonCount(1, 'data');
    foreach ([$shop, $cashier] as $other) {
        (new Shop($mine->id, $other->user))->get('products')->assertForbidden();
    }
    $shop->get('sales')->assertOk()->assertJsonPath('data.0.cashier', 'Cashier');
    $mine->assertBooksAgree();
});

test('BACKUP-4: a changed, cut or foreign file is refused and leaves the shop as it was', function () {
    $shop = shop();
    $shop->product();
    $path = backup_of($shop);
    $text = implode('', gzfile($path));
    $lines = explode("\n", trim($text));
    $bad = [
        'price changed' => gzencode(str_replace('102.00', '902.00', $text)),
        'end missing' => gzencode(implode("\n", array_slice($lines, 0, -1))."\n"),
        'line removed' => gzencode(implode("\n", [...array_slice($lines, 0, 5), ...array_slice($lines, 6)])."\n"),
        'text after the end' => gzencode($text."[]\n"),
        'cut short' => substr(file_get_contents($path), 0, -40),
        'not a backup' => 'name,price',
        'empty' => gzencode(''),
    ];
    foreach ($bad as $what => $content) {
        file_put_contents($path, $content);
        expect(restore_into($shop, $path)->assertStatus(422)->json('code'))->toBe('backup_unreadable', $what);
    }
    $shop->post('shop/restore', ['password' => 'secret-pass'])->assertStatus(422);
    $shop->get('products')->assertOk()->assertJsonPath('meta.total', 1);
    expect(Tenant::count())->toBe(1);
});

test('BACKUP-4: a file from before the key was changed is still read, and one from a newer version is not', function () {
    $shop = shop();
    $path = backup_of($shop);
    $key = config('app.key');
    config(['app.key' => 'base64:'.base64_encode(random_bytes(32))]);
    restore_into($shop, $path)->assertStatus(422);
    config(['app.previous_keys' => [$key]]);
    $shop = new Shop(restore_into($shop, $path)->assertOk()->json('data.id'), $shop->user);

    DB::table('migrations')->insert(['migration' => '2099_01_01_000001_x', 'batch' => 99]);
    $path = backup_of($shop);
    DB::table('migrations')->where('batch', 99)->delete();
    restore_into($shop, $path)->assertStatus(422)->assertJsonPath('code', 'backup_newer');
});

test('BACKUP-5: moving IDs keeps their order and never repeats one', function () {
    $ids = array_map(fn () => (string) Str::uuid7(), range(1, 2000));
    $moved = array_map(fn ($id) => ShopBackup::shift($id, 1 << 47), $ids);
    expect(array_unique($moved))->toHaveCount(2000)->and(array_intersect($moved, $ids))->toBe([])->and(array_filter($moved, Str::isUuid(...)))->toHaveCount(2000);
    $sorted = $moved;
    sort($sorted);
    expect($sorted)->toBe($moved);
    expect(ShopBackup::shift('ffffffff-ffff-7fff-bfff-ffffffffffff', 1))->toBe('ffffffff-ffff-7fff-8000-000000000000');
});
