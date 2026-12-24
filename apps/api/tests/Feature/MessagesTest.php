<?php

use App\Models\SmsMessage;
use App\Services\Sms\SmsService;
use App\Support\TenantContext;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;

function useSms(mixed $answer = ['error' => 0, 'msg' => 'ok', 'data' => ['request_id' => 77]]): void
{
    config(['dokanos.sms' => ['driver' => 'smsnetbd', 'smsnetbd' => ['key' => 'k', 'sender' => null]]]);
    Http::preventStrayRequests();
    Http::fake(['api.sms.net.bd/*' => $answer instanceof Closure ? $answer : Http::response($answer)]);
}

/** @return Collection<int, SmsMessage> */
function smsLog()
{
    return TenantContext::asPlatform(fn () => SmsMessage::orderBy('id')->get());
}

test('SMS-1: message parts are counted as the network charges them', function (string $text, int $parts) {
    expect(SmsService::parts($text))->toBe($parts);
})->with([
    [str_repeat('a', 160), 1], [str_repeat('a', 161), 2], [str_repeat('ক', 70), 1], [str_repeat('ক', 71), 2], [str_repeat('ক', 135), 3], [str_repeat('😀', 35), 1], ['a[b]'.str_repeat('a', 70), 2],
]);

test('SMS-2: a reminder is called sent only when the provider took it', function () {
    $shop = shop(['name' => 'রহমান স্টোর']);
    $customer = $shop->customer(['phone' => '01711111111', 'opening_balance' => '1250']);
    $shop->post("customers/{$customer['id']}/sms")->assertStatus(409)->assertJsonPath('code', 'sms_not_connected');

    useSms();
    $shop->post("customers/{$customer['id']}/sms")->assertCreated()->assertJsonPath('data.sms', 'sent');
    Http::assertSent(fn ($request) => $request['to'] === '01711111111' && $request['msg'] === 'রহমান স্টোর-এ আপনার বাকি ১২৫০ টাকা। সুবিধামতো পরিশোধ করুন।');
    expect(smsLog()->last()->only('status', 'reference', 'parts'))->toBe(['status' => 'sent', 'reference' => '77', 'parts' => 1]);

    $paid = $shop->customer(['name' => 'Paid', 'phone' => '01711111112']);
    $shop->post("customers/{$paid['id']}/sms")->assertStatus(422)->assertJsonPath('code', 'nothing_to_remind');
});

test('SMS-2: a refused message is a failure and costs nothing', function () {
    $shop = shop();
    $customer = $shop->customer(['phone' => '01711111111', 'opening_balance' => '10']);
    useSms(['error' => 417, 'msg' => 'Insufficient balance']);
    $shop->post("customers/{$customer['id']}/sms")->assertStatus(422)->assertJsonPath('code', 'sms_failed');
    expect(smsLog()->last()->only('status', 'error'))->toBe(['status' => 'failed', 'error' => 'provider_417']);
    $shop->get('billing')->assertJsonPath('data.usage.sms', 0);
    expect($shop->get("customers/{$customer['id']}")->json('meta.party.last_reminded_at'))->toBeNull();
});

test('SMS-2: a message without an answer is neither sent nor failed', function () {
    $shop = shop();
    $customer = $shop->customer(['phone' => '01711111111', 'opening_balance' => '10']);
    useSms(fn () => Http::response('gone', 502));
    $shop->post("customers/{$customer['id']}/sms")->assertCreated()->assertJsonPath('data.sms', 'unknown');
    $shop->get('billing')->assertJsonPath('data.usage.sms', 1);
});

test('SMS-3: the plan decides how many messages go out', function () {
    $shop = shop();
    $customer = $shop->customer(['phone' => '01711111111', 'opening_balance' => '10']);
    DB::table('plans')->where('id', 'business')->update(['monthly_sms' => 1]);
    useSms();
    $shop->post("customers/{$customer['id']}/sms")->assertCreated();
    $shop->post("customers/{$customer['id']}/sms")->assertStatus(402)->assertJsonPath('details.what', 'sms');
    expect(smsLog())->toHaveCount(1);
});

test('SMS-4: sign-in codes go out by SMS and are not kept in the log', function () {
    config(['dokanos.otp_driver' => 'sms']);
    $ask = fn () => $this->postJson('/api/v1/auth/otp', ['phone' => '01712345678', 'purpose' => 'register']);
    $ask()->assertStatus(409)->assertJsonPath('code', 'sms_not_connected');

    useSms();
    $this->travel(2)->minutes();
    $ask()->assertOk()->assertJsonPath('data.test_code', null);
    Http::assertSent(function ($request) use (&$code) {
        return preg_match('/^Your Khatapati OTP is (\d{6})$/', $request['msg'], $match) && $code = $match[1];
    });
    expect(json_encode(smsLog()))->not->toContain($code);
    $this->postJson('/api/v1/auth/register', ['phone' => '01712345678', 'code' => $code, 'name' => 'A', 'password' => 'secret-pass'], ['Origin' => config('app.url')])->assertCreated();
});

test('SMS-5: an account typed in the panel sends sign-up and reset codes, and its key is never shown', function () {
    config(['dokanos.otp_driver' => 'screen']);
    $admin = platformAdmin();
    $admin('GET', 'settings')->assertJsonPath('data.sms.connected', false);
    $admin('PUT', 'settings/sms', ['provider' => 'smsnetbd', 'sender' => null])->assertStatus(422);
    $admin('POST', 'settings/sms/test', ['phone' => '01712345678'])->assertStatus(409);

    useSms(fn ($request) => Http::response(str_contains($request->url(), 'balance') ? ['error' => 0, 'data' => ['balance' => '1480.40']] : ['error' => 0, 'data' => ['request_id' => 5]]));
    config(['dokanos.sms.driver' => 'none']);
    $saved = $admin('PUT', 'settings/sms', ['provider' => 'smsnetbd', 'key' => 'secret-key-1234', 'sender' => null])->assertOk()->assertJsonPath('data.sms.key_end', '1234');
    expect($saved->getContent())->not->toContain('secret-key');
    expect(DB::table('platform_settings')->where('key', 'sms_account')->value('value'))->not->toContain('secret-key');
    expect(TenantContext::asPlatform(fn () => DB::table('platform_events')->get()->toJson()))->toContain('sms.connected')->not->toContain('1234');
    $admin('GET', 'settings/sms/balance')->assertJsonPath('data.balance', '1480.40');
    $admin('POST', 'settings/sms/test', ['phone' => '01712345678'])->assertOk()->assertJsonPath('data.status', 'sent');
    $admin('GET', 'health')->assertJsonPath('data.codes', 'sms');

    $shop = shop();
    foreach (['01712345678' => 'register', $shop->user->phone => 'reset'] as $phone => $purpose) {
        $this->postJson('/api/v1/auth/otp', compact('phone', 'purpose'))->assertOk()->assertJsonPath('data.test_code', null);
        Http::assertSent(fn ($request) => $request['api_key'] === 'secret-key-1234' && ($request['to'] ?? null) === (string) $phone && str_contains($request['msg'], 'OTP is'));
    }

    // A new sender name keeps the key. Taking the account away brings the test site's own way back.
    $admin('PUT', 'settings/sms', ['provider' => 'smsnetbd', 'sender' => 'Khatapati'])->assertOk()->assertJsonPath('data.sms.key_end', '1234')->assertJsonPath('data.sms.sender', 'Khatapati');
    $admin('DELETE', 'settings/sms')->assertOk()->assertJsonPath('data.sms.connected', false);
    $admin('GET', 'health')->assertJsonPath('data.codes', 'screen');
});

test('SMS-6: BulkSMSBD is asked in its own way and its answers are read right', function (int $answer, string $status, ?string $error) {
    Http::preventStrayRequests();
    Http::fake(['bulksmsbd.net/api/smsapi' => Http::response(['response_code' => $answer, 'message_id' => 9]), 'bulksmsbd.net/api/getBalanceApi' => Http::response(['balance' => '42.65'])]);
    $admin = platformAdmin();
    $admin('PUT', 'settings/sms', ['provider' => 'bulksmsbd', 'key' => 'secret-key-1234', 'sender' => null])->assertStatus(422);
    $admin('PUT', 'settings/sms', ['provider' => 'bulksmsbd', 'key' => 'secret-key-1234', 'sender' => '8809617000000'])->assertOk()->assertJsonPath('data.sms.provider', 'bulksmsbd');
    $admin('GET', 'settings/sms/balance')->assertJsonPath('data.balance', '42.65');
    $admin('POST', 'settings/sms/test', ['phone' => '01712345678'])->assertOk()->assertExactJson(['data' => compact('status', 'error')]);
    Http::assertSent(fn ($request) => ($request['number'] ?? null) === '8801712345678' && $request['senderid'] === '8809617000000' && $request['api_key'] === 'secret-key-1234');

    // Another provider needs its own key.
    $admin('PUT', 'settings/sms', ['provider' => 'smsnetbd', 'sender' => null])->assertStatus(422);
})->with([[202, 'sent', null], [1007, 'failed', 'provider_1007'], [1032, 'failed', 'provider_1032'], [1005, 'unknown', 'provider_1005']]);

test('SMS-5: all codes of a day together have a limit', function () {
    config(['dokanos.otp_driver' => 'screen', 'dokanos.otp_daily_total' => 2]);
    $ask = fn (string $phone) => $this->postJson('/api/v1/auth/otp', ['phone' => $phone, 'purpose' => 'register']);
    $ask('01712345671')->assertOk();
    $ask('01712345672')->assertOk();
    $ask('01712345673')->assertStatus(429);
});

test('NEWS-1: the morning round tells each person what concerns them, once', function () {
    $this->travelTo(now('Asia/Dhaka')->setTime(8, 0));
    $shop = shop();
    $product = $shop->product(['min_stock' => '20']);
    $shop->sell($product, '1', ['payments' => [['method' => 'cash', 'amount' => '102']]])->assertCreated();
    $customer = $shop->customer(['phone' => '01711111111', 'opening_balance' => '300']);
    $shop->call('PATCH', "customers/{$customer['id']}", ['due_date' => now('Asia/Dhaka')->addDay()->toDateString()])->assertOk();
    $cashier = $shop->as('cashier');
    $this->travel(1)->days();

    $this->artisan('dokanos:daily')->assertSuccessful();
    $this->artisan('dokanos:daily')->assertSuccessful();
    $kinds = fn (Shop $who) => collect($who->get('notices')->json('data'))->pluck('kind')->sort()->values()->all();
    expect($kinds($shop))->toBe(['day_summary', 'dues_today', 'low_stock'])
        ->and($kinds($cashier))->toBe(['dues_today', 'low_stock']);
    $summary = collect($shop->get('notices')->json('data'))->firstWhere('kind', 'day_summary')['data'];
    expect($summary)->toMatchArray(['sales' => 1, 'net_sales' => '102.00', 'net_profit' => '52.00']);

    $shop->get('notices')->assertJsonPath('meta.new', 3);
    $shop->post('notices/seen')->assertNoContent();
    $shop->get('notices')->assertJsonPath('meta.new', 0);
    $cashier->get('notices')->assertJsonPath('meta.new', 2);
});

test('NEWS-1: the owner hears that the plan is ending', function () {
    $shop = shop();
    $this->travel(8)->days();
    $shop->get('shop');
    $this->artisan('dokanos:daily')->assertSuccessful();
    $this->travel(7)->days();
    $shop->get('shop');
    $this->artisan('dokanos:daily')->assertSuccessful();
    expect(collect($shop->get('notices')->json('data'))->pluck('kind')->all())->toBe(['plan_ended', 'plan_ending']);
});

test('NEWS-2: automatic reminders go only when the owner wants them, and not again the next morning', function () {
    $this->travelTo(now('Asia/Dhaka')->setTime(9, 0));
    $shop = shop();
    $today = now('Asia/Dhaka')->toDateString();
    foreach (['01711111111' => '300', '01711111112' => '0'] as $phone => $due) {
        $customer = $shop->customer(['name' => $phone, 'phone' => $phone, 'opening_balance' => $due]);
        $shop->call('PATCH', "customers/{$customer['id']}", ['due_date' => $today])->assertOk();
    }
    useSms();
    $this->artisan('dokanos:daily')->assertSuccessful();
    Http::assertNothingSent();

    $shop->call('PATCH', 'shop', ['auto_reminders' => true])->assertOk();
    $this->artisan('dokanos:daily')->assertSuccessful();
    $this->artisan('dokanos:daily')->assertSuccessful();
    Http::assertSentCount(1);
});
