<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\SubscriptionPayment;
use App\Services\Billing\BillingService;
use App\Services\PlatformLog;
use Illuminate\Http\Request;

class PaymentController extends Controller
{
    public function index(Request $request)
    {
        $data = $request->validate(['status' => ['nullable', 'in:waiting,paid,refused,failed,started']]);
        $status = $data['status'] ?? 'waiting';

        return $this->page(
            SubscriptionPayment::with(['tenant:id,name,phone,erased_at', 'invoice.plan:id,name_bn,name_en'])->where('status', $status)
                ->orderBy('created_at', $status === 'waiting' ? 'asc' : 'desc')->orderBy('id')->paginate(30),
            fn (SubscriptionPayment $p) => $p->only('id', 'gateway', 'status', 'amount', 'channel', 'sender', 'transaction_id', 'details', 'note', 'created_at', 'reviewed_at')
                + ['shop' => $p->tenant->erased_at ? null : $p->tenant->only('id', 'name', 'phone'), 'invoice' => $p->invoice->only('number', 'plan', 'months', 'amount', 'status')],
        );
    }

    public function review(Request $request, string $payment, BillingService $billing, PlatformLog $log)
    {
        $data = $request->validate(['received' => ['required', 'boolean'], 'note' => ['nullable', 'required_if_declined:received', 'string', 'max:255']]);
        $payment = $billing->review($payment, (bool) $data['received'], $request->user('platform')->id, $data['note'] ?? null);
        $log->record($data['received'] ? 'payment.approved' : 'payment.refused', $payment->tenant_id, ['number' => $payment->invoice->number, 'amount' => $payment->amount, 'transaction_id' => $payment->transaction_id, 'note' => $payment->note]);

        return $this->data($payment->only('id', 'status'));
    }
}
