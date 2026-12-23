<?php

use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

test('BAKI-2 and the plan\'s worked example: due 1000, credit sale 500, payment 300 gives 1200', function () {
    $shop = shop();
    $rice = $shop->product();
    $shop->post('purchases', ['client_id' => (string) Str::uuid(), 'paid' => '1120', 'items' => [['variant_id' => $rice['id'], 'quantity' => '20', 'unit_cost' => '56']]])->assertCreated();
    expect($shop->get('products')->json('data.0.average_cost'))->toBe('54.00');

    $karim = $shop->customer(['opening_balance' => '1000']);
    $shop->sell($rice, '5', ['customer_id' => $karim['id'], 'invoice_discount' => '10', 'payments' => [['method' => 'cash', 'amount' => '300']]])
        ->assertCreated()->assertJson(['data' => ['total' => '500.00', 'paid' => '300.00', 'due' => '200.00', 'cost' => '270.00']]);

    $statement = $shop->get("customers/{$karim['id']}")->assertOk();
    expect($statement->json('meta.party.balance'))->toBe('1200.00')
        ->and(array_column($statement->json('data'), 'balance'))->toBe(['1200.00', '1500.00', '1000.00']);
    expect($shop->profit())->toMatchArray(['sales' => '510.00', 'discounts' => '10.00', 'net_sales' => '500.00', 'cost_of_goods' => '270.00', 'gross_profit' => '230.00']);
    $shop->assertBooksAgree();
});

test('SHOP-2: opening balances are not sales or profit', function () {
    $shop = shop(['opening_cash' => '5000']);
    $shop->product();
    $shop->customer(['opening_balance' => '700']);

    expect($shop->profit())->toMatchArray(['sales' => '0.00', 'net_profit' => '0.00'])
        ->and($shop->position())->toMatchArray(['receivable' => '700.00', 'stock_value' => '500.00'])
        ->and($shop->position()['money']['cash'])->toBe('5000.00');
});

test('POS-3: change is exact and the drawer keeps only the bill', function () {
    $shop = shop();
    $rice = $shop->product();
    $shop->sell($rice, '1.5', ['payments' => [['method' => 'cash', 'amount' => '500']]])
        ->assertCreated()->assertJson(['data' => ['total' => '153.00', 'paid' => '153.00', 'change' => '347.00']]);
    expect($shop->position()['money']['cash'])->toBe('153.00');
});

test('POS-4: a payment can be split and a mobile payment cannot exceed the bill', function () {
    $shop = shop();
    $rice = $shop->product();
    $shop->sell($rice, '1', ['payments' => [['method' => 'bkash', 'amount' => '60', 'reference' => 'TX1'], ['method' => 'cash', 'amount' => '42']]])->assertCreated();
    expect($shop->position()['money'])->toMatchArray(['cash' => '42.00', 'bkash' => '60.00']);
    $shop->sell($rice, '1', ['payments' => [['method' => 'nagad', 'amount' => '103']]])->assertJsonPath('code', 'payment_too_large');
    $shop->assertBooksAgree();
});

test('BR-5 and POS-5: Baki needs a customer and respects the credit limit', function () {
    $shop = shop();
    $rice = $shop->product();
    $shop->sell($rice, '1')->assertJsonPath('code', 'customer_required');

    $karim = $shop->customer(['credit_limit' => '150']);
    $cashier = $shop->as('cashier');
    $cashier->sell($rice, '1', ['customer_id' => $karim['id']])->assertCreated();
    $cashier->sell($rice, '1', ['customer_id' => $karim['id']])->assertForbidden()->assertJsonPath('code', 'credit_limit_exceeded');
    $shop->sell($rice, '1', ['customer_id' => $karim['id']])->assertCreated();
});

test('POS-2: a cashier cannot discount above the limit but the owner can', function () {
    $shop = shop();
    $rice = $shop->product(['sale_price' => '100']);
    $pay = ['payments' => [['method' => 'cash', 'amount' => '100']]];
    $cashier = $shop->as('cashier');
    $cashier->sell($rice, '1', $pay + ['invoice_discount' => '5'])->assertCreated();
    $cashier->sell($rice, '1', $pay + ['invoice_discount' => '5.01'])->assertForbidden()->assertJsonPath('code', 'discount_over_limit');
    $shop->sell($rice, '1', $pay + ['invoice_discount' => '50'])->assertCreated();
    $shop->sell($rice, '1', $pay + ['invoice_discount' => '101'])->assertJsonPath('code', 'discount_too_large');
});

test('POS-6: repeating a sale request creates one sale, and changed content is refused', function () {
    $shop = shop();
    $rice = $shop->product();
    $body = ['client_id' => (string) Str::uuid(), 'payments' => [['method' => 'cash', 'amount' => '102']]];
    $first = $shop->sell($rice, '1', $body)->assertCreated()->json('data');
    $again = $shop->sell($rice, '1', $body)->assertOk()->json('data');

    expect($again['id'])->toBe($first['id'])->and($shop->get('products')->json('data.0.stock'))->toBe('9.000');
    $shop->sell($rice, '2', $body)->assertStatus(409)->assertJsonPath('code', 'idempotency_conflict');
    $shop->assertBooksAgree();
});

test('BR-6: a sale above stock is blocked unless the owner allows it', function () {
    $shop = shop();
    $rice = $shop->product();
    $pay = ['payments' => [['method' => 'cash', 'amount' => '5000']]];
    $shop->sell($rice, '10.001', $pay)->assertStatus(409)->assertJson(['code' => 'insufficient_stock', 'details' => ['available' => '10.000']]);

    $shop->call('PATCH', 'shop', ['allow_negative_stock' => true])->assertOk();
    $shop->sell($rice, '12', $pay)->assertCreated()->assertJsonPath('data.cost', '600.00');
    $shop->assertBooksAgree();

    // Two were sold early at an estimated 50. They really cost 60, so 20 more goes to cost of goods.
    $shop->post('purchases', ['client_id' => (string) Str::uuid(), 'paid' => '600', 'items' => [['variant_id' => $rice['id'], 'quantity' => '10', 'unit_cost' => '60']]])->assertCreated();
    expect($shop->get('products')->json('data.0'))->toMatchArray(['stock' => '8.000', 'stock_value' => '480.00', 'average_cost' => '60.00'])
        ->and($shop->profit()['cost_of_goods'])->toBe('620.00');
    $shop->assertBooksAgree();
});

test('a changed price is refused, so the customer never pays an unseen price', function () {
    $shop = shop();
    $rice = $shop->product();
    $shop->call('PATCH', "products/{$rice['id']}", ['sale_price' => '110'])->assertOk();
    $shop->sell($rice, '1', ['payments' => [['method' => 'cash', 'amount' => '110']]])->assertStatus(409)->assertJson(['code' => 'price_changed', 'details' => ['price' => '110.00']]);
});

test('RET-3: cancelling a sale restores stock, cash and Baki, once', function () {
    $shop = shop();
    $rice = $shop->product();
    $karim = $shop->customer();
    $sale = $shop->sell($rice, '3', ['customer_id' => $karim['id'], 'payments' => [['method' => 'cash', 'amount' => '100']]])->json('data');

    $shop->as('cashier')->post("sales/{$sale['id']}/reverse", ['reason' => 'x'])->assertForbidden();
    $shop->post("sales/{$sale['id']}/reverse", [])->assertUnprocessable();
    $shop->post("sales/{$sale['id']}/reverse", ['reason' => 'Wrong item'])->assertOk()->assertJsonPath('data.status', 'reversed');
    $shop->post("sales/{$sale['id']}/reverse", ['reason' => 'Again'])->assertStatus(409);

    expect($shop->position())->toMatchArray(['receivable' => '0.00', 'stock_value' => '500.00'])
        ->and($shop->position()['money']['cash'])->toBe('0.00')
        ->and($shop->profit())->toMatchArray(['net_sales' => '0.00', 'gross_profit' => '0.00'])
        ->and($shop->get('sales')->json('meta.total'))->toBe(1);
    $shop->assertBooksAgree();
});

test('BR-2: posted ledger rows cannot be changed or deleted, even by a query', function (string $table) {
    $shop = shop();
    $shop->sell($shop->product(), '1', ['payments' => [['method' => 'cash', 'amount' => '102']]])->assertCreated();
    expect(fn () => $shop->inside(fn () => DB::transaction(fn () => DB::table($table)->delete())))->toThrow(QueryException::class, 'append-only');
})->with(['ledger_entries', 'journal_entries', 'payments', 'stock_movements', 'audit_logs']);

test('the database refuses an unbalanced journal entry', function () {
    $shop = shop();
    $shop->product();
    expect(fn () => $shop->inside(fn () => DB::transaction(function () use ($shop) {
        DB::table('ledger_entries')->insert([
            'id' => (string) Str::uuid7(), 'tenant_id' => $shop->id, 'account' => 'cash', 'debit' => 5, 'credit' => 0,
            'journal_entry_id' => DB::table('journal_entries')->value('id'),
        ]);
        DB::statement('SET CONSTRAINTS ALL IMMEDIATE');
    })))->toThrow(QueryException::class, 'unbalanced');
});

test('the till lists what this shop sells most often first', function () {
    $shop = shop();
    $shop->product(['name' => 'Apple']);
    $often = $shop->product(['name' => 'Zinc']);
    $shop->sell($often, '1', ['payments' => [['method' => 'cash', 'amount' => '102']]])->assertCreated();
    $names = fn (string $query) => array_column($shop->get("products{$query}")->assertOk()->json('data'), 'name');
    expect($names('?sort=popular'))->toBe(['Zinc', 'Apple'])->and($names(''))->toBe(['Apple', 'Zinc']);
    expect($shop->get('sales')->json('data.0.products'))->toBe(['Zinc']);
});

test('a sale keeps its real time when the database server uses another time zone', function () {
    // phpunit.xml sets PGTZ to New York, as on a US host.
    expect(DB::selectOne('SHOW timezone')->TimeZone)->toBe('UTC');
    $user = User::create(['name' => 'Owner', 'phone' => '01710000998', 'password' => 'secret-pass']);
    expect(abs(DB::selectOne('SELECT extract(epoch FROM created_at - clock_timestamp()) AS gap FROM users WHERE id = ?', [$user->id])->gap))->toBeLessThan(5);
});

test('numbers typed with Bangla digits find customers, sales and products', function () {
    $shop = shop();
    $karim = $shop->customer(['phone' => '01711111112']);
    $shop->customer(['name' => 'Rina', 'phone' => '01811111113']);
    $rice = $shop->product(['barcode' => '8901234', 'name' => 'তেল ৫ লিটার']);
    $sale = $shop->sell($rice, '1', ['customer_id' => $karim['id']])->json('data');
    $find = fn (string $path, string $search) => array_column($shop->get("{$path}?".http_build_query(compact('search')))->assertOk()->json('data'), 'id');
    expect($find('customers', '০১৭১১'))->toBe([$karim['id']])
        ->and($find('sales', '০১৭১১'))->toBe([$sale['id']])
        ->and($find('sales', strtr($sale['number'], array_combine(range('0', '9'), mb_str_split('০১২৩৪৫৬৭৮৯')))))->toBe([$sale['id']])
        ->and($find('products', '৮৯০১২৩৪'))->toBe([$rice['id']])
        ->and($find('products', '৫ লিটার'))->toBe([$rice['id']]);
});
