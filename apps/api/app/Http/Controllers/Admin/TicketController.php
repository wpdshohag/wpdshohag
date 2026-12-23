<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\SupportMessage;
use App\Models\SupportTicket;
use App\Services\Notices;
use App\Services\PlatformLog;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class TicketController extends Controller
{
    public function index(Request $request)
    {
        $data = $request->validate(['status' => ['nullable', 'in:open,answered,closed']]);

        return $this->page(
            SupportTicket::with('tenant:id,name')->where('status', $data['status'] ?? 'open')->oldest('last_message_at')->orderBy('id')->paginate(30),
            fn (SupportTicket $t) => $t->only('id', 'subject', 'status', 'last_message_at') + ['shop' => $t->tenant->only('id', 'name')],
        );
    }

    public function show(string $ticket)
    {
        $ticket = SupportTicket::with('tenant:id,name,phone')->findOrFail($ticket);

        return $this->data($ticket->only('id', 'subject', 'status', 'last_message_at') + [
            'shop' => $ticket->tenant->only('id', 'name', 'phone'),
            'messages' => $ticket->messages()->with('user:id,name')->oldest('created_at')->orderBy('id')->get()
                ->map(fn (SupportMessage $m) => $m->only('id', 'body', 'created_at') + ['from' => $m->user_id ? 'shop' : 'platform', 'name' => $m->user?->name]),
        ]);
    }

    public function reply(Request $request, string $ticket, Notices $notices)
    {
        $data = $request->validate(['body' => ['required', 'string', 'max:4000']]);
        $ticket = SupportTicket::findOrFail($ticket);
        DB::transaction(function () use ($ticket, $data, $request, $notices) {
            $message = SupportMessage::create(['tenant_id' => $ticket->tenant_id, 'ticket_id' => $ticket->id, 'admin_id' => $request->user('platform')->id, 'body' => $data['body']]);
            $ticket->update(['status' => 'answered', 'last_message_at' => now()]);
            $notices->tell($ticket->tenant_id, 'support_reply', $message->id, ['ticket_id' => $ticket->id, 'subject' => $ticket->subject]);
        });

        return $this->show($ticket->id);
    }

    public function close(string $ticket, PlatformLog $log)
    {
        $found = SupportTicket::findOrFail($ticket);
        $found->update(['status' => 'closed']);
        $log->record('ticket.closed', $found->tenant_id, ['subject' => $found->subject]);

        return $this->show($ticket);
    }
}
