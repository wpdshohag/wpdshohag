<?php

use App\Models\PlatformSetting;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;

test('SEC-1: every endpoint with a record ID answers "not found" for another shop', function () {
    $mine = shop();
    $other = shop();
    $product = $other->product();
    $customer = $other->customer();
    $supplier = $other->post('suppliers', ['name' => 'Trader'])->json('data');
    $sale = $other->sell($product, '1', ['payments' => [['method' => 'cash', 'amount' => '102']]])->assertCreated()->json('data');
    $purchase = $other->post('purchases', ['client_id' => (string) Str::uuid(), 'paid' => '50', 'items' => [['variant_id' => $product['id'], 'quantity' => '1', 'unit_cost' => '50']]])->assertCreated()->json('data');
    $expense = $other->post('expenses', ['client_id' => (string) Str::uuid(), 'category' => 'rent', 'amount' => '5', 'method' => 'cash'])->json('data');
    $employee = $other->post('employees', ['name' => 'Ali', 'phone' => '01911111111', 'role' => 'cashier', 'password' => 'first-pass'])->assertCreated()->json('data');
    $branch = $other->branch();
    $transfer = $other->post('transfers', ['client_id' => (string) Str::uuid(), 'to_branch_id' => $branch, 'items' => [['variant_id' => $product['id'], 'quantity' => '1']]])->assertCreated()->json('data');
    $lot = $other->post("products/{$product['id']}/lots", ['quantity' => '1', 'expires_on' => '2030-01-01'])->assertCreated()->json('data');
    $ticket = $other->post('support', ['subject' => 'Help', 'body' => 'x'])->assertCreated()->json('data');
    PlatformSetting::write('transfer_numbers', ['bkash' => '01700000000']);
    $payment = $other->post('billing/pay', ['plan' => 'starter', 'months' => 1, 'gateway' => 'transfer', 'channel' => 'bkash', 'sender' => '01711111111', 'transaction_id' => 'ABC1234567'])->assertCreated()->json('data.payment');
    $quote = $other->post('quotes', ['client_id' => (string) Str::uuid(), 'valid_until' => '2099-01-01', 'items' => [['name' => 'x', 'quantity' => '1', 'unit_price' => '1']]])->assertCreated()->json('data');
    $delivery = $other->post("sales/{$sale['id']}/delivery", ['courier' => 'x', 'recipient' => 'x', 'phone' => '01711111111', 'address' => 'x', 'cod_amount' => '0'])->assertCreated()->json('data');
    $debt = $other->sell($product, '1', ['customer_id' => $customer['id']])->assertCreated()->json('data');
    $parcel = $other->post("sales/{$debt['id']}/delivery", ['courier' => 'x', 'recipient' => 'x', 'phone' => '01711111111', 'address' => 'x', 'cod_amount' => '102'])->json('data');
    $other->post("deliveries/{$parcel['id']}/move", ['to' => 'delivered'])->assertOk();
    $settlement = $other->post('settlements', ['client_id' => (string) Str::uuid(), 'deliveries' => [$parcel['id']], 'charge' => '0', 'method' => 'cash'])->assertCreated()->json('data');
    $worker = $other->post('payroll/workers', ['name' => 'x', 'monthly_salary' => '1'])->assertCreated()->json('data');
    $entry = $other->post("payroll/workers/{$worker['id']}/entries", ['client_id' => (string) Str::uuid(), 'kind' => 'bonus', 'amount' => '1'])->assertCreated()->json('data');
    $again = shop();
    $closed = $again->id;
    $again->post('shop/reset', ['password' => 'secret-pass'])->assertOk();
    $ids = ['books' => $closed, 'quote' => $quote['id'], 'delivery' => $delivery['id'], 'settlement' => $settlement['id'], 'worker' => $worker['id'], 'entry' => $entry['id'], 'branch' => $branch, 'transfer' => $transfer['id'], 'ticket' => $ticket['id'], 'payment' => $payment['id'], 'lot' => $lot['id'], 'employee' => $employee['id'], 'variant' => $product['id'], 'customer' => $customer['id'], 'supplier' => $supplier['id'], 'sale' => $sale['id'], 'purchase' => $purchase['id'], 'expense' => $expense['id']];

    $checked = 0;
    foreach (Route::getRoutes() as $route) {
        if (! str_starts_with($route->uri(), 'api/v1/') || ! preg_match('/\{(\w+)\}/', $route->uri(), $match)
            // The payment company's callback and the platform panel are covered in BillingTest and PlatformTest.
            || str_starts_with($route->uri(), 'api/v1/admin/') || $match[1] === 'result'
            // The name of a report, not a record.
            || $match[1] === 'fact') {
            continue;
        }
        $path = Str::after(str_replace($match[0], $ids[$match[1]], $route->uri()), 'api/v1/');
        $method = $route->methods()[0];
        expect($mine->call($method, $path, ['reason' => 'x', 'quantity' => '1', 'name' => 'x', 'client_id' => (string) Str::uuid(), 'amount' => '1', 'method' => 'cash', 'label' => 'x', 'sale_price' => '1', 'expires_on' => '2030-01-01', 'body' => 'x', 'to' => 'sent', 'courier' => 'x', 'recipient' => 'x', 'phone' => '01711111111', 'address' => 'x', 'cod_amount' => '0'])->status())
            ->toBe(404, "{$method} {$path}");
        $checked++;
    }
    expect($checked)->toBeGreaterThan(10);

    // Another shop's IDs inside a request body are refused as well.
    $mine->sell($product, '1', ['payments' => [['method' => 'cash', 'amount' => '102']]])->assertStatus(409)->assertJsonPath('code', 'product_unavailable');
    $own = $mine->product();
    $mine->sell($own, '1', ['customer_id' => $customer['id']])->assertNotFound();
});

test('SEC-1: lists and totals never include another shop', function () {
    $mine = shop();
    $other = shop();
    $other->product();
    $other->customer(['opening_balance' => '900']);

    foreach (['products', 'customers', 'suppliers', 'sales', 'purchases', 'expenses', 'lots?days=3650', 'instalments'] as $path) {
        $mine->get($path)->assertOk()->assertJsonPath('meta.total', 0);
    }
    expect($mine->position())->toMatchArray(['receivable' => '0.00', 'stock_value' => '0.00']);
});

test('SEC-1: a shop header without membership is refused', function () {
    $mine = shop();
    $other = shop();
    (new Shop($other->id, $mine->user))->get('products')->assertForbidden()->assertJsonPath('code', 'shop_not_available');
    (new Shop('not-a-uuid', $mine->user))->get('products')->assertForbidden();
});

test('TEAM-2: a removed employee is refused on the next request', function () {
    $shop = shop();
    $cashier = $shop->as('cashier');
    $cashier->get('products')->assertOk();
    $shop->inside(fn () => DB::table('tenant_user_memberships')->where('user_id', $cashier->user->id)->update(['is_active' => false]));
    $cashier->get('products')->assertForbidden();
});

test('SEC-1: PostgreSQL itself hides and refuses other shops\' rows', function () {
    $mine = shop();
    $other = shop();
    $other->product();

    $tables = array_column(DB::select("SELECT table_name FROM information_schema.columns WHERE column_name = 'tenant_id' AND table_schema = 'public'"), 'table_name');
    $protected = array_column(DB::select('SELECT relname FROM pg_class WHERE relrowsecurity AND relforcerowsecurity'), 'relname');
    expect(array_diff($tables, $protected))->toBe([]);

    expect(DB::table('products')->count())->toBe(0)
        ->and($mine->inside(fn () => DB::table('products')->count()))->toBe(0)
        ->and($other->inside(fn () => DB::table('products')->count()))->toBe(1);

    expect(fn () => $mine->inside(fn () => DB::transaction(fn () => DB::table('product_categories')->insert([
        'id' => (string) Str::uuid7(), 'tenant_id' => $other->id, 'name' => 'Planted',
    ]))))->toThrow(QueryException::class, 'row-level security');
});

test('roles are enforced on the server', function () {
    $shop = shop();
    $product = $shop->product();
    $denied = [
        'cashier' => ['products' => ['name' => 'X', 'unit' => 'pc', 'sale_price' => '1'], 'expenses' => [], "products/{$product['id']}/count" => []],
        'inventory_manager' => ['sales' => [], 'expenses' => [], 'customers' => []],
        'accountant' => ['sales' => [], "products/{$product['id']}/count" => []],
    ];
    foreach ($denied as $role => $calls) {
        $employee = $shop->as($role);
        foreach ($calls as $path => $body) {
            $employee->post($path, $body)->assertForbidden()->assertJsonPath('code', 'forbidden');
        }
    }

    $row = $shop->as('cashier')->get('products')->json('data.0');
    expect($row)->not->toHaveKeys(['average_cost', 'stock_value']);
    expect($shop->as('cashier')->get('dashboard')->json('data'))->not->toHaveKey('today');
});
