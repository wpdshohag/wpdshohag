<?php

namespace App\Http\Controllers\Api;

use App\Enums\PaymentMethod;
use App\Enums\Permission;
use App\Http\Controllers\Controller;
use App\Models\Sale;
use App\Services\ReportService;
use App\Services\SaleService;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class SaleController extends Controller
{
    public function __construct(private TenantContext $context, private SaleService $sales) {}

    public function index(Request $request, ReportService $reports)
    {
        $filters = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'from' => ['nullable', 'date_format:Y-m-d', 'required_with:to'],
            'to' => ['nullable', 'date_format:Y-m-d', 'required_with:from', 'after_or_equal:from'],
            'status' => ['nullable', 'in:due,reversed'],
        ]);
        $page = Sale::with(['customer:id,name', 'user:id,name', 'items:id,sale_id,name'])
            // A cashier sees their own sales only.
            ->when($this->context->role()->value === 'cashier', fn ($q) => $q->where('user_id', $request->user()->id))
            ->when($filters['from'] ?? null, function ($q) use ($filters, $reports) {
                [$start, $end] = $reports->range($filters['from'], $filters['to']);
                $q->where('occurred_at', '>=', $start)->where('occurred_at', '<', $end);
            })
            ->when(($filters['status'] ?? null) === 'due', fn ($q) => $q->where('due', '>', 0)->where('status', 'posted'))
            ->when(($filters['status'] ?? null) === 'reversed', fn ($q) => $q->where('status', 'reversed'))
            ->when($filters['search'] ?? null, function ($q, $search) {
                $like = '%'.addcslashes($search, '%_\\').'%';
                $q->where(fn ($q) => $q->where('number', 'ilike', $like)->orWhereHas('customer', fn ($c) => $c->where('name', 'ilike', $like)->orWhere('phone', 'like', $like)));
            })
            ->latest('occurred_at')->orderByDesc('id')->paginate(30);

        return $this->page($page, fn (Sale $sale) => $this->summary($sale));
    }

    public function show(Request $request, Sale $sale)
    {
        abort_if($this->context->role()->value === 'cashier' && $sale->user_id !== $request->user()->id, 404);

        return $this->data($this->detail($sale));
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'client_id' => ['required', 'uuid'],
            'customer_id' => ['nullable', 'uuid'],
            'invoice_discount' => ['nullable', ...self::MONEY],
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*.variant_id' => ['required', 'uuid'],
            'items.*.quantity' => ['required', ...self::QUANTITY],
            'items.*.unit_price' => ['required', ...self::MONEY],
            'items.*.discount' => ['nullable', ...self::MONEY],
            'payments' => ['nullable', 'array', 'max:6'],
            'payments.*.method' => ['required', Rule::enum(PaymentMethod::class)],
            'payments.*.amount' => ['required', ...self::MONEY],
            'payments.*.reference' => ['nullable', 'string', 'max:60'],
        ]);
        $sale = $this->sales->create($data);

        return $this->data($this->detail($sale), $sale->wasRecentlyCreated ? 201 : 200);
    }

    public function reverse(Request $request, Sale $sale)
    {
        $data = $request->validate(['reason' => ['required', 'string', 'max:255']]);

        return $this->data($this->detail($this->sales->reverse($sale, $data['reason'])));
    }

    private function summary(Sale $sale): array
    {
        return $sale->only('id', 'number', 'status', 'total', 'paid', 'due', 'occurred_at') + [
            'customer' => $sale->customer?->only('id', 'name'),
            'cashier' => $sale->user->name,
            'products' => $sale->items->pluck('name')->all(),
        ];
    }

    private function detail(Sale $sale): array
    {
        $sale->load(['customer', 'user', 'items', 'payments']);
        $tenant = $this->context->tenant();
        $row = $this->summary($sale) + $sale->only('subtotal', 'item_discount', 'invoice_discount', 'change') + [
            'shop' => $tenant->only('name', 'phone', 'address'),
            'customer_phone' => $sale->customer?->phone,
            'items' => $sale->items->map->only('id', 'name', 'unit', 'quantity', 'unit_price', 'discount', 'line_total')->all(),
            'payments' => $sale->payments->where('direction', 'in')->map->only('method', 'amount', 'reference')->values()->all(),
        ];
        if ($this->context->can(Permission::ViewReports)) {
            $row['cost'] = $sale->cost;
        }

        return $row;
    }
}
