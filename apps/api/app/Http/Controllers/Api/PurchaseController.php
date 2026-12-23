<?php

namespace App\Http\Controllers\Api;

use App\Enums\PaymentMethod;
use App\Http\Controllers\Controller;
use App\Models\Purchase;
use App\Services\PurchaseService;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class PurchaseController extends Controller
{
    public function index(Request $request)
    {
        $filters = $request->validate(['search' => ['nullable', 'string', 'max:100']]);
        $page = Purchase::with('supplier:id,name')
            ->when($filters['search'] ?? null, function ($q, $search) {
                $like = '%'.addcslashes($search, '%_\\').'%';
                $q->where(fn ($q) => $q->where('number', 'ilike', $like)->orWhere('reference', 'ilike', $like)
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
            'paid' => ['nullable', ...self::MONEY],
            'method' => ['nullable', Rule::enum(PaymentMethod::class)],
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*.variant_id' => ['required', 'uuid', 'distinct'],
            'items.*.quantity' => ['required', ...self::QUANTITY],
            'items.*.unit_cost' => ['required', ...self::MONEY],
        ]);
        $purchase = $purchases->create($data);

        return $this->data($this->detail($purchase), $purchase->wasRecentlyCreated ? 201 : 200);
    }

    private function summary(Purchase $purchase): array
    {
        return $purchase->only('id', 'number', 'reference', 'status', 'total', 'paid', 'due', 'occurred_at')
            + ['supplier' => $purchase->supplier?->only('id', 'name')];
    }

    private function detail(Purchase $purchase): array
    {
        $purchase->load(['supplier', 'items']);

        return $this->summary($purchase) + $purchase->only('subtotal', 'discount')
            + ['items' => $purchase->items->map->only('id', 'name', 'unit', 'quantity', 'unit_cost', 'line_total')->all()];
    }
}
