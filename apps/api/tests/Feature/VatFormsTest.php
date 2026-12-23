<?php

use App\Support\Decimal;
use Carbon\CarbonImmutable;
use Illuminate\Support\Str;

beforeEach(function () {
    $this->travelTo(CarbonImmutable::parse('2026-08-10 11:00', 'Asia/Dhaka'));
    $this->shop = shop();
    $this->shop->call('PATCH', 'shop', ['vat_rate' => '15', 'vat_number' => '000123456-0101', 'vat_signer_name' => 'Rahim', 'vat_signer_title' => 'Owner'])->assertOk()->assertJsonPath('data.vat_signer_name', 'Rahim');
    $this->soap = $this->shop->product(['name' => 'Soap', 'sale_price' => '115', 'opening_stock' => '0', 'purchase_cost' => '1']);
    $this->milk = $this->shop->product(['name' => 'Milk', 'sale_price' => '100', 'opening_stock' => '0', 'purchase_cost' => '1', 'vat_rate' => '0']);
    $this->mill = $this->shop->post('suppliers', ['name' => 'Mill', 'vat_number' => '000999999-0202', 'address' => 'Tongi'])->assertCreated()->json('data');
    $this->buy = fn (array $product, string $quantity, string $cost, array $data = []) => $this->shop->post('purchases', $data + [
        'client_id' => (string) Str::uuid(), 'supplier_id' => $this->mill['id'], 'items' => [['variant_id' => $product['id'], 'quantity' => $quantity, 'unit_cost' => $cost]],
    ]);
    $this->credited = ['vat' => '75', 'vat_claim' => true, 'vat_invoice_number' => 'M-1', 'vat_invoice_date' => '2026-08-09'];
    $this->return = fn (string $from = '2026-08-01', string $to = '2026-08-31') => $this->shop->get("vat/return?from={$from}&to={$to}")->assertOk()->json('data');
    $this->cash = fn (string $amount) => ['payments' => [['method' => 'cash', 'amount' => $amount]]];
});

/** What the return says must be what the books say. */
function assertReturnAgrees(array $return): void
{
    expect((string) Decimal::of($return['owed_before'])->plus($return['net'])->minus($return['paid']))->toBe($return['owed_after']);
}

test('VAT-4: every sale gets a VAT invoice with its own yearly number and the price without tax', function () {
    ($this->buy)($this->soap, '10', '57.50')->assertCreated();
    ($this->buy)($this->milk, '10', '80')->assertCreated();
    $buyer = $this->shop->customer(['name' => 'Karim', 'address' => 'Dhaka', 'vat_number' => '000111111-0303']);
    $sale = $this->shop->post('sales', ['client_id' => (string) Str::uuid(), 'customer_id' => $buyer['id'], 'invoice_discount' => '33',
        'items' => [['variant_id' => $this->soap['id'], 'quantity' => '2', 'unit_price' => '115'], ['variant_id' => $this->milk['id'], 'quantity' => '1', 'unit_price' => '100']]])
        ->assertCreated()->assertJsonPath('data.vat_invoice_number', '2026-27-00001')->json('data');
    $paper = $this->shop->get("sales/{$sale['id']}/vat")->assertOk()->json('data');
    expect($paper['seller'])->toMatchArray(['vat_number' => '000123456-0101', 'signer_name' => 'Rahim'])
        ->and($paper['buyer'])->toMatchArray(['name' => 'Karim', 'vat_number' => '000111111-0303', 'destination' => 'Dhaka'])
        ->and($paper['items'][0])->toMatchArray(['unit_price' => '90.00', 'value' => '180.00', 'vat_rate' => '15.00', 'vat' => '27.00', 'total' => '207.00'])
        ->and($paper['items'][1])->toMatchArray(['value' => '90.00', 'vat_rate' => '0.00', 'vat' => '0.00', 'total' => '90.00'])
        ->and($paper)->toMatchArray(['value' => '270.00', 'vat' => '27.00', 'total' => '297.00', 'credit_notes' => []]);

    // The shop may correct the buyer. A later change of the customer does not touch the paper.
    $this->shop->call('PUT', "sales/{$sale['id']}/vat", ['name' => 'Karim & Sons', 'destination' => 'Savar'])->assertOk()->assertJsonPath('data.buyer.destination', 'Savar')->assertJsonPath('data.total', '297.00');
    $this->shop->call('PATCH', "customers/{$buyer['id']}", ['name' => 'Someone else'])->assertOk();
    $this->shop->get("sales/{$sale['id']}/vat")->assertJsonPath('data.buyer.name', 'Karim & Sons');

    // Numbers start again in July, and another branch has its own.
    $second = $this->shop->branch();
    $this->shop->at($second)->post('sales', ['client_id' => (string) Str::uuid(), 'items' => [['name' => 'Tea', 'quantity' => '1', 'unit_price' => '23']]] + ($this->cash)('23'))
        ->assertCreated()->assertJsonPath('data.vat_invoice_number', '2026-27-B2-00001');
    $this->travelTo(CarbonImmutable::parse('2027-07-01 00:30', 'Asia/Dhaka'));
    $this->shop->sell($this->soap, '1', ($this->cash)('115'))->assertCreated()->assertJsonPath('data.vat_invoice_number', '2027-28-00001');
});

test('VAT-5: returns and cancelled sales get credit notes', function () {
    ($this->buy)($this->soap, '10', '57.50')->assertCreated();
    $sale = $this->shop->sell($this->soap, '2', ($this->cash)('230'))->assertCreated()->json('data');
    $this->shop->post("sales/{$sale['id']}/returns", ['client_id' => (string) Str::uuid(), 'settle' => 'refund', 'method' => 'cash', 'restock' => true, 'reason' => 'Torn',
        'items' => [['sale_item_id' => $sale['items'][0]['id'], 'quantity' => '1']]])->assertCreated();
    $note = $this->shop->get("sales/{$sale['id']}/vat")->json('data.credit_notes.0');
    expect($note)->toMatchArray(['number' => '2026-27-00001', 'reason' => 'Torn', 'total' => '115.00', 'vat' => '15.00'])
        ->and($note['items'][0])->toMatchArray(['name' => 'Soap', 'quantity' => '1.000', 'unit_price' => '115.00', 'amount' => '115.00']);

    $other = $this->shop->sell($this->soap, '1', ($this->cash)('115'))->assertCreated()->json('data');
    $this->shop->post("sales/{$other['id']}/reverse", ['reason' => 'Mistake'])->assertOk();
    $this->shop->get("sales/{$other['id']}/vat")->assertJsonPath('data.cancelled', true)->assertJsonPath('data.credit_notes.0.number', '2026-27-00002')->assertJsonPath('data.credit_notes.0.reason', 'Mistake');

    // The sale cancelled in the same month is left out, the return is a credit note.
    $return = ($this->return)();
    expect($return)->toMatchArray(['supplies' => [['note' => 4, 'rate' => '15.00', 'value' => '200.00', 'vat' => '30.00']], 'credit_notes' => '15.00', 'net' => '15.00', 'payable' => '15.00']);
    assertReturnAgrees($return);
});

test('VAT-6: VAT on a purchase is taken back and is no part of the cost', function () {
    // 1,150 for 10 soaps and 10 milk: 575 of it is soap with 75 VAT inside.
    $bill = $this->shop->post('purchases', $this->credited + ['client_id' => (string) Str::uuid(), 'supplier_id' => $this->mill['id'], 'items' => [
        ['variant_id' => $this->soap['id'], 'quantity' => '10', 'unit_cost' => '57.50'], ['variant_id' => $this->milk['id'], 'quantity' => '10', 'unit_cost' => '57.50'],
    ]])->assertCreated()->assertJsonPath('data.vat', '75.00')->assertJsonPath('data.vat_credit', '75.00')->json('data');
    expect($this->shop->position())->toMatchArray(['stock_value' => '1075.00', 'payable' => '1150.00', 'vat_owed' => '-75.00']);
    $this->shop->assertBooksAgree();

    // A third of the soaps goes back in three small returns: the shares add up.
    foreach ([1, 2] as $quantity) {
        $this->shop->post("purchases/{$bill['id']}/returns", ['client_id' => (string) Str::uuid(), 'settle' => 'due_first', 'method' => 'cash', 'reason' => 'x',
            'items' => [['purchase_item_id' => $bill['items'][0]['id'], 'quantity' => (string) $quantity]]])->assertCreated();
    }
    expect($this->shop->position())->toMatchArray(['stock_value' => '925.00', 'payable' => '977.50', 'vat_owed' => '-52.50'])
        ->and($this->shop->profit()['cost_of_goods'])->toBe('0.00');
    $this->shop->assertBooksAgree();

    $return = ($this->return)();
    expect($return)->toMatchArray(['credit' => '75.00', 'purchase_returns' => '22.50', 'net' => '-52.50', 'surplus' => '0.00'])
        ->and($return['purchases'])->toBe([['note' => 12, 'value' => '575.00', 'vat' => '0.00'], ['note' => 14, 'value' => '500.00', 'vat' => '75.00']]);
    assertReturnAgrees($return);

    // Next month the surplus lowers what is paid.
    $this->travelTo(CarbonImmutable::parse('2026-09-05 11:00', 'Asia/Dhaka'));
    $this->shop->sell($this->soap, '7', ($this->cash)('805'))->assertCreated();
    $this->shop->post('cashbook/moves', ['client_id' => (string) Str::uuid(), 'kind' => 'vat_paid', 'amount' => '52.50', 'method' => 'cash'])->assertCreated();
    $return = ($this->return)('2026-09-01', '2026-09-30');
    expect($return)->toMatchArray(['net' => '105.00', 'surplus' => '52.50', 'payable' => '52.50', 'paid' => '52.50', 'owed_after' => '0.00']);
    assertReturnAgrees($return);
    expect($this->shop->get('reports/vat?from=2026-08-01&to=2026-08-31')->json('data.months.0'))->toMatchArray(['collected' => '0.00', 'credited' => '52.50']);
});

test('VAT-7: credit needs proof, a standard rate and a believable amount', function () {
    ($this->buy)($this->soap, '10', '57.50', ['vat' => '75.02'])->assertStatus(422)->assertJsonPath('code', 'vat_too_large');
    ($this->buy)($this->soap, '10', '57.50', ['vat' => '75', 'vat_claim' => true])->assertStatus(422)->assertJsonPath('code', 'vat_proof_missing');
    ($this->buy)($this->soap, '10', '57.50', ['supplier_id' => null, 'paid' => '575'] + $this->credited)->assertStatus(422)->assertJsonPath('code', 'vat_proof_missing');
    ($this->buy)($this->soap, '10', '57.50', ['vat_claim' => false] + $this->credited)->assertCreated()->assertJsonPath('data.vat', '75.00')->assertJsonPath('data.vat_credit', '0.00');
    expect($this->shop->position())->toMatchArray(['stock_value' => '575.00', 'vat_owed' => '0.00'])->and(($this->return)()['purchases'][0])->toMatchArray(['note' => 21, 'value' => '500.00', 'vat' => '75.00']);

    // Goods sold at a trader's lower rate give no credit.
    $rice = $this->shop->product(['name' => 'Rice', 'opening_stock' => '0', 'purchase_cost' => '1', 'vat_rate' => '5']);
    ($this->buy)($rice, '10', '57.50', $this->credited)->assertCreated()->assertJsonPath('data.vat_credit', '0.00');
    $this->shop->call('PATCH', 'shop', ['vat_rate' => null])->assertOk();
    ($this->buy)($this->soap, '1', '57.50', ['vat' => '1'])->assertStatus(422)->assertJsonPath('code', 'vat_off');
    $sale = $this->shop->sell($this->soap, '1', ($this->cash)('115'))->assertCreated()->assertJsonPath('data.vat_invoice_number', null)->json('data');
    $this->shop->get("sales/{$sale['id']}/vat")->assertStatus(404)->assertJsonPath('code', 'no_vat_invoice');
    expect(($this->return)()['sales_without_vat'])->toBe(1);
    $this->shop->assertBooksAgree();
});

test('VAT-8: a cancellation in a later month is a credit note there', function () {
    ($this->buy)($this->soap, '10', '57.50')->assertCreated();
    $sale = $this->shop->sell($this->soap, '1', ($this->cash)('115'))->assertCreated()->json('data');
    $this->travelTo(CarbonImmutable::parse('2026-09-05 11:00', 'Asia/Dhaka'));
    $this->shop->post("sales/{$sale['id']}/reverse", ['reason' => 'x'])->assertOk();
    $august = ($this->return)();
    $september = ($this->return)('2026-09-01', '2026-09-30');
    $both = ($this->return)('2026-08-01', '2026-09-30');
    expect($august['net'])->toBe('15.00')->and($september)->toMatchArray(['output' => '0.00', 'credit_notes' => '15.00', 'net' => '-15.00'])->and($both)->toMatchArray(['output' => '0.00', 'credit_notes' => '0.00', 'net' => '0.00']);
    array_map(assertReturnAgrees(...), [$august, $september, $both]);
});

test('VAT-9: the register follows one product through the month and agrees with the stock', function () {
    ($this->buy)($this->soap, '10', '57.50', $this->credited)->assertCreated();
    $this->travel(1)->minutes();
    $buyer = $this->shop->customer(['name' => 'Karim', 'national_id' => '1234567890']);
    $sale = $this->shop->sell($this->soap, '2', ['customer_id' => $buyer['id']] + ($this->cash)('230'))->assertCreated()->json('data');
    $this->travel(1)->minutes();
    $this->shop->post("sales/{$sale['id']}/reverse", ['reason' => 'x'])->assertOk();
    $this->travelTo(CarbonImmutable::parse('2026-09-05 11:00', 'Asia/Dhaka'));
    $this->shop->sell($this->soap, '1', ($this->cash)('115'))->assertCreated();

    $page = $this->shop->get("vat/register/{$this->soap['id']}?from=2026-08-01&to=2026-08-31")->assertOk()->json('data');
    expect($page['name'])->toBe('Soap')->and($page['rows'])->toHaveCount(3)
        ->and($page['rows'][0])->toMatchArray(['type' => 'purchase', 'in_quantity' => '10.000', 'in_value' => '500.00', 'bill' => ['number' => 'M-1', 'date' => '2026-08-09'], 'seller' => ['name' => 'Mill', 'address' => 'Tongi', 'party_id' => '000999999-0202']])
        ->and($page['rows'][1])->toMatchArray(['type' => 'sale', 'out_quantity' => '2.000', 'out_value' => '200.00', 'vat' => '30.00', 'closing_quantity' => '8.000', 'closing_value' => '400.00'])
        ->and($page['rows'][1]['buyer'])->toMatchArray(['name' => 'Karim', 'party_id' => '1234567890'])->and($page['rows'][1]['invoice']['number'])->toBe('2026-27-00001')
        ->and($page['rows'][2])->toMatchArray(['type' => 'sale_reversal', 'in_quantity' => '2.000', 'note' => '2026-27-00001'])
        ->and($page['closing'])->toBe(['quantity' => '10.000', 'value' => '500.00']);
    $this->shop->get("vat/register/{$this->soap['id']}?from=2026-09-01&to=2026-09-30")->assertJsonPath('data.opening', ['quantity' => '10.000', 'value' => '500.00'])->assertJsonPath('data.closing', ['quantity' => '9.000', 'value' => $this->shop->position()['stock_value']]);
    expect($this->shop->get('vat/register?from=2026-09-01&to=2026-09-30')->json('data'))->toHaveCount(1)
        ->and($this->shop->get('vat/register?from=2026-08-01&to=2026-08-31')->json('data.0'))->toMatchArray(['name' => 'Soap', 'opening' => '0', 'arrived' => '12.000', 'gone' => '2.000', 'closing' => '10.000']);
});

test('VAT-10: bills above two lakh are listed, and only the right people see the forms', function () {
    ($this->buy)($this->soap, '4000', '57.50', ['reference' => 'X-9'])->assertCreated();
    $this->shop->sell($this->soap, '1', ($this->cash)('115'))->assertCreated();
    $large = $this->shop->sell($this->soap, '2000', ($this->cash)('230000'))->assertCreated()->json('data');
    $bills = $this->shop->get('vat/large-bills?from=2026-08-01&to=2026-08-31')->assertOk()->json('data');
    expect($bills['purchases'])->toHaveCount(1)->and($bills['purchases'][0])->toMatchArray(['number' => 'X-9', 'date' => '2026-08-10', 'total' => '230000.00', 'name' => 'Mill', 'party_id' => '000999999-0202'])
        ->and($bills['sales'])->toHaveCount(1)->and($bills['sales'][0])->toMatchArray(['id' => $large['id'], 'number' => '2026-27-00002', 'name' => null]);
    $this->shop->get('vat/return?from=2026-01-01&to=2027-12-31')->assertStatus(422);

    $cashier = $this->shop->as('cashier');
    foreach (['return', 'large-bills', 'register', "register/{$this->soap['id']}"] as $path) {
        $cashier->get("vat/{$path}?from=2026-08-01&to=2026-08-31")->assertForbidden();
    }
    $cashier->get("sales/{$large['id']}/vat")->assertNotFound();
    shop()->get("sales/{$large['id']}/vat")->assertNotFound();
    shop()->get("vat/register/{$this->soap['id']}?from=2026-08-01&to=2026-08-31")->assertNotFound();
});
