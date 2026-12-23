<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AssistantQuestion;
use App\Services\Assistant\Assistant;
use App\Services\Assistant\ShopFacts;
use App\Services\Billing\Entitlements;
use App\Support\TenantContext;
use Illuminate\Http\Request;

/** Answers about the shop: ready-made ones straight from its records, and free questions through the assistant. */
class AssistantController extends Controller
{
    public function __construct(private TenantContext $context, private ShopFacts $facts) {}

    public function index(Request $request, Entitlements $plan)
    {
        return $this->data([
            'connected' => Assistant::isConnected(),
            'enabled' => $this->context->tenant()->assistant_enabled,
            'asked' => $plan->usage()['questions'],
            'limit' => $plan->current()['plan']->monthly_questions,
            'facts' => array_keys($this->facts->allowed()),
            // Everyone sees their own questions only.
            'questions' => AssistantQuestion::where('user_id', $request->user()->id)->where('status', 'answered')->latest('created_at')->limit(20)->get()->map($this->present(...)),
        ]);
    }

    public function fact(Request $request, string $fact)
    {
        return $this->data($this->facts->read($fact, $request->only('from', 'to', 'days', 'search', 'branches')));
    }

    public function ask(Request $request, Assistant $assistant)
    {
        $data = $request->validate(['conversation_id' => ['required', 'uuid'], 'question' => ['required', 'string', 'max:500']]);

        return $this->data($this->present($assistant->ask($data['conversation_id'], $data['question'])), 201);
    }

    private function present(AssistantQuestion $question): array
    {
        return $question->only('id', 'conversation_id', 'question', 'answer', 'created_at') + ['sources' => $question->sources ?? []];
    }
}
