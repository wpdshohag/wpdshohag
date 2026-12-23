<?php

namespace App\Http\Controllers\Api;

use App\Enums\PaymentMethod;
use App\Http\Controllers\Controller;
use App\Models\CashCount;
use App\Services\CashService;
use App\Services\ReportService;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** The cash book: one day of the cash box or another account, and the count that closes the day. */
class CashController extends Controller
{
    public function __construct(private CashService $cash, private ReportService $reports) {}

    public function show(Request $request, TenantContext $context)
    {
        $data = $request->validate([
            'date' => ['nullable', 'date_format:Y-m-d'],
            'method' => ['nullable', Rule::enum(PaymentMethod::class)],
        ]);
        $date = $data['date'] ?? $this->reports->today();
        [$start, $end] = $this->reports->range($date, $date);

        return $this->data([
            'date' => $date,
            'today' => $this->reports->today(),
            'balance' => (string) $this->cash->balance(PaymentMethod::Cash),
            'counts' => CashCount::with('user:id,name')->where('branch_id', $context->branch()->id)->where('occurred_at', '>=', $start)->where('occurred_at', '<', $end)->latest('occurred_at')->get()
                ->map(fn (CashCount $c) => $c->only('id', 'number', 'expected', 'counted', 'difference', 'note', 'occurred_at') + ['user' => $c->user->name]),
        ] + $this->reports->moneyDay($data['method'] ?? 'cash', $date));
    }

    public function move(Request $request)
    {
        $move = $this->cash->move($request->validate([
            'client_id' => ['required', 'uuid'],
            'kind' => ['required', 'in:owner_in,owner_out,transfer,vat_paid,to_branch'],
            'amount' => ['required', ...self::MONEY, 'gt:0'],
            'method' => ['required', Rule::enum(PaymentMethod::class), Rule::when($request->input('kind') === 'to_branch', 'in:cash')],
            'to_branch_id' => ['nullable', 'required_if:kind,to_branch', 'prohibited_unless:kind,to_branch', 'uuid'],
            'to_method' => ['nullable', 'required_if:kind,transfer', 'different:method', Rule::enum(PaymentMethod::class)],
            'note' => ['nullable', 'string', 'max:255'],
        ]));

        return $this->data($move->only('id', 'number', 'kind', 'amount'), $move->wasRecentlyCreated ? 201 : 200);
    }

    public function count(Request $request)
    {
        $count = $this->cash->count($request->validate([
            'client_id' => ['required', 'uuid'],
            'expected' => ['required', 'numeric', 'regex:/^-?\d{1,10}(\.\d{1,2})?$/'],
            'counted' => ['required', ...self::MONEY],
            'note' => ['nullable', 'string', 'max:255'],
        ]));

        return $this->data($count->only('id', 'number', 'expected', 'counted', 'difference'), $count->wasRecentlyCreated ? 201 : 200);
    }
}
