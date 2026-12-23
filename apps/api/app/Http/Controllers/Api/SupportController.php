<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\PlatformSetting;
use App\Models\SupportMessage;
use App\Models\SupportTicket;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Questions from a shop to the platform. Each person sees the ones they asked, and the owner sees all. */
class SupportController extends Controller
{
    public function __construct(private TenantContext $context) {}

    public function index(Request $request)
    {
        return response()->json([
            'data' => $this->tickets($request)->latest('last_message_at')->limit(50)->get()->map->only('id', 'subject', 'status', 'last_message_at'),
            'meta' => ['phone' => PlatformSetting::read('support_phone')],
        ]);
    }

    public function store(Request $request)
    {
        $data = $request->validate(['subject' => ['required', 'string', 'max:160'], 'body' => ['required', 'string', 'max:4000']]);
        $ticket = DB::transaction(function () use ($data, $request) {
            $ticket = SupportTicket::create(['tenant_id' => $this->context->tenant()->id, 'user_id' => $request->user()->id, 'subject' => $data['subject'], 'status' => 'open', 'last_message_at' => now()]);
            $this->write($ticket, $request, $data['body']);

            return $ticket;
        });

        return $this->data($this->present($ticket), 201);
    }

    public function show(Request $request, string $ticket)
    {
        return $this->data($this->present($this->find($request, $ticket)));
    }

    public function reply(Request $request, string $ticket)
    {
        $data = $request->validate(['body' => ['required', 'string', 'max:4000']]);
        $ticket = $this->find($request, $ticket);
        DB::transaction(function () use ($ticket, $request, $data) {
            $this->write($ticket, $request, $data['body']);
            $ticket->update(['status' => 'open', 'last_message_at' => now()]);
        });

        return $this->data($this->present($ticket), 201);
    }

    private function write(SupportTicket $ticket, Request $request, string $body): void
    {
        SupportMessage::create(['tenant_id' => $ticket->tenant_id, 'ticket_id' => $ticket->id, 'user_id' => $request->user()->id, 'body' => $body]);
    }

    private function tickets(Request $request)
    {
        return SupportTicket::where('tenant_id', $this->context->tenant()->id)
            ->when($this->context->role()->value !== 'owner', fn ($q) => $q->where('user_id', $request->user()->id));
    }

    private function find(Request $request, string $id): SupportTicket
    {
        return $this->tickets($request)->whereKey($id)->firstOrFail();
    }

    private function present(SupportTicket $ticket): array
    {
        return $ticket->only('id', 'subject', 'status', 'last_message_at') + [
            'messages' => $ticket->messages()->with('user:id,name')->oldest('created_at')->orderBy('id')->get()
                ->map(fn (SupportMessage $m) => $m->only('id', 'body', 'created_at') + ['from' => $m->user_id ? 'shop' : 'platform', 'name' => $m->user?->name]),
        ];
    }
}
