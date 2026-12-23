<?php

use Anthropic\Client as Claude;
use GuzzleHttp\Client as Http;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** The real client library with a provider that answers from this list. Nothing leaves the machine. */
function fakeClaude(array $answers): ArrayObject
{
    config(['dokanos.assistant.key' => 'test-key']);
    $sent = new ArrayObject;
    $stack = HandlerStack::create(new MockHandler($answers));
    $stack->push(Middleware::history($sent));
    app()->bind(Claude::class, fn () => new Claude(apiKey: 'test-key', requestOptions: ['transporter' => new Http(['handler' => $stack]), 'maxRetries' => 0]));

    return $sent;
}

function claudeSays(array $content, string $stop = 'end_turn'): Response
{
    return new Response(200, ['Content-Type' => 'application/json'], json_encode([
        'id' => 'msg_1', 'type' => 'message', 'role' => 'assistant', 'model' => 'claude-opus-5-6', 'content' => $content, 'stop_reason' => $stop, 'stop_sequence' => null,
        'usage' => ['input_tokens' => 100, 'output_tokens' => 20, 'cache_read_input_tokens' => 0, 'cache_creation_input_tokens' => 0],
    ]));
}

function reads(string $fact, array $input = []): Response
{
    return claudeSays([
        ['type' => 'thinking', 'thinking' => '', 'signature' => 'signed'],
        ['type' => 'tool_use', 'id' => 'toolu_1', 'name' => $fact, 'input' => (object) $input],
    ], 'tool_use');
}

function sentBody(ArrayObject $sent, int $index): object
{
    return json_decode((string) $sent[$index]['request']->getBody());
}

function ask(Shop $shop, string $question = 'আজ কত লাভ হলো?', ?string $conversation = null)
{
    return $shop->post('assistant', ['conversation_id' => $conversation ?? (string) Str::uuid(), 'question' => $question]);
}

test('AI-1 ready-made questions are answered from the records without any provider', function () {
    config(['dokanos.assistant.key' => null]);
    $shop = shop();
    $rice = $shop->product(['name' => 'Rice', 'opening_stock' => '10', 'purchase_cost' => '50', 'sale_price' => '60']);
    $soap = $shop->product(['name' => 'Soap', 'opening_stock' => '4', 'purchase_cost' => '20', 'sale_price' => '30']);
    $rahim = $shop->customer(['name' => 'Rahim', 'phone' => '01711111111']);
    $shop->sell($rice, '8', ['customer_id' => $rahim['id'], 'payments' => []])->assertCreated();
    $today = now('Asia/Dhaka')->toDateString();

    $shop->get('assistant')->assertOk()->assertJsonPath('data.connected', false);
    ask($shop)->assertServiceUnavailable()->assertJsonPath('code', 'assistant_not_connected');
    $shop->get("assistant/facts/profit_and_sales?from={$today}&to={$today}")->assertOk()->assertJsonPath('data.data.summary.gross_profit', $shop->profit()['gross_profit']);
    $shop->get('assistant/facts/customers_owing')->assertJsonPath('data.data.0.name', 'Rahim')->assertJsonPath('data.data.0.owes', '480.00')->assertDontSee('01711111111');
    // 8 sold in 30 days leaves 2 for 7 days.
    $shop->get('assistant/facts/stock_running_out?days=7')->assertJsonCount(1, 'data.data')->assertJsonPath('data.data.0.name', 'Rice')->assertJsonPath('data.data.0.days_left', 7);
    $shop->get('assistant/facts/stock_running_out?days=6')->assertJsonCount(0, 'data.data');
    $shop->get('assistant/facts/slow_products?days=30')->assertJsonCount(0, 'data.data');
    $this->travel(40)->days();
    $shop->get('assistant/facts/slow_products?days=30')->assertJsonPath('data.data.*.name', ['Rice', 'Soap']);
    $shop->get('assistant/facts/find_product?search=soa')->assertJsonPath('data.data.0.sale_price', '30.00');
    foreach (['money_now', 'suppliers_owed', 'expiring_goods?days=30', "daily_sales?from={$today}&to={$today}", "top_products?from={$today}&to={$today}", "expenses?from={$today}&to={$today}", "staff_sales?from={$today}&to={$today}"] as $fact) {
        $shop->get("assistant/facts/{$fact}")->assertOk();
    }
    $shop->get('assistant/facts/drop_tables')->assertForbidden();
    $shop->get('assistant/facts/profit_and_sales?from=2020-01-01&to=2026-01-01')->assertUnprocessable();
});

test('AI-2 an answer is made of what was read, and the question is kept with its source', function () {
    $shop = shop();
    $sent = fakeClaude([reads('money_now'), claudeSays([['type' => 'text', 'text' => 'এখন হাতে নগদ আছে ৳০।']]), claudeSays([['type' => 'text', 'text' => 'না।']])]);
    ask($shop)->assertForbidden()->assertJsonPath('code', 'assistant_off');
    $shop->call('PATCH', 'shop', ['assistant_enabled' => true])->assertOk();
    $talk = (string) Str::uuid();

    ask($shop, 'হাতে কত টাকা?', $talk)->assertCreated()->assertJsonPath('data.answer', 'এখন হাতে নগদ আছে ৳০।')->assertJsonPath('data.sources', [['fact' => 'money_now']]);
    [$first, $second] = [sentBody($sent, 0), sentBody($sent, 1)];
    expect($first->model)->toBe('claude-opus-5-6')->and($first->messages)->toHaveCount(1);
    // The thinking and the call go back exactly as they came, and an input without fields stays an object.
    expect($second->messages[1]->content[0]->signature)->toBe('signed')->and($second->messages[1]->content[1]->input)->toEqual((object) [])
        ->and($second->messages[2]->content[0]->tool_use_id)->toBe('toolu_1')->and($second->messages[2]->content[0]->content)->toContain('"cash":"0.00"');
    foreach ($first->tools as $tool) {
        expect($tool->input_schema->properties)->toBeObject();
    }

    ask($shop, 'আর বিকাশে?', $talk)->assertCreated();
    expect(array_column(sentBody($sent, 2)->messages, 'role'))->toBe(['user', 'assistant', 'user']);
    $shop->get('assistant')->assertJsonPath('data.asked', 2)->assertJsonCount(2, 'data.questions');
    expect($shop->inside(fn () => DB::table('assistant_questions')->oldest('created_at')->value('input_tokens')))->toBe(200);
    $shop->as('manager')->get('assistant')->assertJsonCount(0, 'data.questions');
});

test('AI-3 a cashier gets no profit from it, even when the model asks for it', function () {
    $shop = shop();
    $shop->call('PATCH', 'shop', ['assistant_enabled' => true]);
    $cashier = $shop->as('cashier');
    $cashier->get('assistant/facts/money_now')->assertForbidden();
    $sent = fakeClaude([reads('money_now'), claudeSays([['type' => 'text', 'text' => 'আপনার পদে এটি দেখা যায় না।']])]);
    ask($cashier)->assertCreated()->assertJsonPath('data.sources', []);
    expect(array_column(sentBody($sent, 0)->tools, 'name'))->not->toContain('money_now', 'profit_and_sales', 'slow_products')
        ->and(sentBody($sent, 1)->messages[2]->content[0]->is_error)->toBeTrue();
});

test('AI-4 a failed answer says so and does not count, and the plan limit holds', function () {
    $shop = shop();
    $shop->call('PATCH', 'shop', ['assistant_enabled' => true]);
    $limit = $shop->get('assistant')->json('data.limit');
    expect($limit)->toBeGreaterThan(0);
    fakeClaude([
        new Response(529, ['Content-Type' => 'application/json'], '{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'),
        claudeSays([], 'refusal'),
        claudeSays([['type' => 'text', 'text' => 'অর্ধেক']], 'max_tokens'),
    ]);
    foreach (range(1, 3) as $try) {
        ask($shop)->assertStatus(502)->assertJsonPath('code', 'assistant_failed');
    }
    $shop->get('assistant')->assertJsonPath('data.asked', 0)->assertJsonCount(0, 'data.questions');
    $row = fn () => ['id' => (string) Str::uuid(), 'tenant_id' => $shop->id, 'user_id' => $shop->user->id, 'conversation_id' => (string) Str::uuid(), 'question' => '?', 'answer' => '!', 'status' => 'answered', 'created_at' => now()];
    $shop->inside(fn () => DB::table('assistant_questions')->insert(array_map($row, range(1, $limit))));
    ask($shop)->assertStatus(402)->assertJsonPath('code', 'plan_limit')->assertJsonPath('details.what', 'questions');
});

test('AI-5 the reading stops after a few rounds and answers with what it has', function () {
    $shop = shop();
    $shop->call('PATCH', 'shop', ['assistant_enabled' => true]);
    $sent = fakeClaude([...array_map(fn () => reads('money_now'), range(1, 4)), claudeSays([['type' => 'text', 'text' => 'ঠিক আছে।']])]);
    ask($shop)->assertCreated()->assertJsonCount(1, 'data.sources');
    expect($sent)->toHaveCount(5)->and(sentBody($sent, 3)->tool_choice->type)->toBe('auto')->and(sentBody($sent, 4)->tool_choice->type)->toBe('none');
});
