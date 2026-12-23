<?php

namespace App\Http\Controllers\Api;

use App\Enums\PaymentMethod;
use App\Http\Controllers\Controller;
use App\Models\Purchase;
use App\Services\PurchaseReturnService;
use App\Services\PurchaseService;
use App\Support\Phone;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class PurchaseController extends Controller
{
    public function index(Request $request, TenantContext $context)
    {
        $filters = $request->validate(['search' => ['nullable', 'string', 'max:100']]);
        $page = Purchase::with('supplier:id,name')->where('branch_id', $context->branch()->id)
            ->when($filters['search'] ?? null, function ($q, $search) {
                $like = '%'.addcslashes($search, '%_\\').'%';
                $digits = Phone::latinDigits($like);
                $q->where(fn ($q) => $q->where('number', 'ilike', $digits)->orWhere('reference', 'ilike', $digits)
                    ->orWhereHas('supplier', fn ($s) => $s->where('name', 'ilike', $like)));
            })
            ->latest('occurred_at')->orderByDesc('id')->paginate(30);

        return $this->page($page, fn (Purchase $purchase) => $this->summary($purchase));
    }

    public function show(Purchase $purchase)
    {
        return $this->data($this->detail($purchase));
    }

    public function store(Request $request, PurchaseService $purchases)
    {
        $data = $request->validate([
            'client_id' => ['required', 'uuid'],
            'supplier_id' => ['nullable', 'uuid'],
            'reference' => ['nullable', 'string', 'max:60'],
            'discount' => ['nullable', ...self::MONEY],
            'vat' => ['nullable', ...self::MONEY],
            'vat_claim' => ['nullable', 'boolean'],
            'vat_invoice_number' => ['nullable', 'string', 'max:60'],
            'vat_invoice_date' => ['nullable', 'date_format:Y-m-d'],
            'paid' => ['nullable', ...self::MONEY],
            'method' => ['nullable', Rule::enum(PaymentMethod::class)],
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*.variant_id' => ['required', 'uuid'],
            'items.*.quantity' => ['required', ...self::QUANTITY],
            'items.*.unit_cost' => ['required', ...self::MONEY],
            'items.*.serials' => ['nullable', 'array', 'max:500'],
            'items.*.serials.*' => ['required', 'string', 'max:60'],
            'items.*.batch_no' => ['nullable', 'string', 'max:60'],
            'items.*.expires_on' => ['nullable', 'date_format:Y-m-d'],
        ]);
        $purchase = $purchases->create($data);

        return $this->data($this->detail($purchase), $purchase->wasRecentlyCreated ? 201 : 200);
    }

    public function return(Request $request, Purchase $purchase, PurchaseReturnService $returns)
    {
        $returns->create($purchase, $request->validate([
            'client_id' => ['required', 'uuid'],
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*.purchase_item_id' => ['required', 'uuid', 'distinct'],
            'items.*.quantity' => ['required', ...self::QUANTITY],
            'items.*.serials' => ['nullable', 'array', 'max:500'],
            'items.*.serials.*' => ['required', 'string', 'max:60'],
            'settle' => ['required', 'in:due_first,refund'],
            'method' => ['required', Rule::enum(PaymentMethod::class)],
            'reason' => ['required', 'string', 'max:255'],
        ]));

        return $this->data($this->detail($purchase->fresh()), 201);
    }

    private function summary(Purchase $purchase): array
    {
        return $purchase->only('id', 'number', 'reference', 'status', 'total', 'paid', 'due', 'occurred_at')
            + ['supplier' => $purchase->supplier?->only('id', 'name')];
    }

    private function detail(Purchase $purchase): array
    {
        $purchase->load(['branch', 'supplier', 'items', 'returns.user', 'returns.items']);
        $returned = app(PurchaseReturnService::class)->returned($purchase->items->pluck('id')->all());

        return $this->summary($purchase) + $purchase->only('subtotal', 'discount', 'vat', 'vat_credit', 'vat_invoice_number') + ['vat_invoice_date' => $purchase->vat_invoice_date?->toDateString()]
            + [
                'branch' => $purchase->branch->only('id', 'name'),
                'items' => $purchase->items->map(fn ($i) => $i->only('id', 'name', 'unit', 'quantity', 'unit_cost', 'line_total', 'batch_no') + [
                    'serials' => $i->serials ?? [], 'expires_on' => $i->expires_on?->toDateString(), 'returned' => $returned[$i->id]->quantity ?? '0.000',
                    // What was paid for the line after the bill's discount, and how much of it already came back.
                    'landed_value' => $i->landed_value, 'returned_value' => $returned[$i->id]->amount ?? '0.00',
                ])->all(),
                'returns' => $purchase->returns->map(fn ($r) => $r->only('id', 'number', 'total', 'credited', 'refunded', 'method', 'reason', 'occurred_at') + ['user' => $r->user->name, 'serials' => $r->items->flatMap(fn ($i) => $i->serials ?? [])->values()->all()])->all(),
            ];
    }
}
