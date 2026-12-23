<?php

namespace App\Http\Controllers\Api;

use App\Enums\PaymentMethod;
use App\Enums\Permission;
use App\Http\Controllers\Controller;
use App\Models\Sale;
use App\Models\Worker;
use App\Services\Audit;
use App\Services\InstalmentService;
use App\Services\ReportService;
use App\Services\SaleReturnService;
use App\Services\SaleService;
use App\Support\Phone;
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
            'status' => ['nullable', 'in:due,reversed,review,returned'],
            'branches' => ['nullable', 'in:here,all'],
        ]);
        $together = ($filters['branches'] ?? null) === 'all' && $this->context->everyBranch();
        $page = Sale::with(['customer:id,name', 'user:id,name', 'items:id,sale_id,name', ...($together ? ['branch:id,name'] : [])])
            ->when(! $together, fn ($q) => $q->where('branch_id', $this->context->branch()->id))
            // A cashier sees their own sales only.
            ->when(! $this->context->can(Permission::ViewAllSales), fn ($q) => $q->where('user_id', $request->user()->id))
            ->when($filters['from'] ?? null, function ($q) use ($filters, $reports) {
                [$start, $end] = $reports->range($filters['from'], $filters['to']);
                $q->where('occurred_at', '>=', $start)->where('occurred_at', '<', $end);
            })
            ->when(($filters['status'] ?? null) === 'due', fn ($q) => $q->where('due', '>', 0)->where('status', 'posted'))
            ->when(($filters['status'] ?? null) === 'reversed', fn ($q) => $q->where('status', 'reversed'))
            ->when(($filters['status'] ?? null) === 'review', fn ($q) => $q->whereNotNull('flags')->whereNull('reviewed_at'))
            ->when(($filters['status'] ?? null) === 'returned', fn ($q) => $q->whereHas('returns'))
            ->when($filters['search'] ?? null, function ($q, $search) {
                $like = '%'.addcslashes($search, '%_\\').'%';
                $digits = Phone::latinDigits($like);
                $q->where(fn ($q) => $q->where('number', 'ilike', $digits)->orWhereHas('customer', fn ($c) => $c->where('name', 'ilike', $like)->orWhere('phone', 'like', $digits)));
            })
            ->latest('occurred_at')->orderByDesc('id')->paginate(30);

        return $this->page($page, fn (Sale $sale) => $this->summary($sale) + ($together ? ['branch' => $sale->branch->only('id', 'name')] : []));
    }

    public function show(Request $request, Sale $sale)
    {
        abort_if(! $this->context->can(Permission::ViewAllSales) && $sale->user_id !== $request->user()->id, 404);

        return $this->data($this->detail($sale));
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'client_id' => ['required', 'uuid'],
            'customer_id' => ['nullable', 'uuid', 'prohibits:new_customer'],
            'quote_id' => ['nullable', 'uuid'],
            'seller_id' => ['nullable', 'uuid'],
            'new_customer' => ['nullable', 'array:name,phone'],
            'new_customer.name' => ['required_with:new_customer', 'string', 'max:120'],
            'new_customer.phone' => ['required_with:new_customer', self::phoneRule()],
            'due_date' => ['nullable', 'date_format:Y-m-d'],
            'offline' => ['nullable', 'boolean'],
            'sold_at' => ['nullable', 'required_if:offline,true', 'date'],
            'invoice_discount' => ['nullable', ...self::MONEY],
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*.variant_id' => ['nullable', 'uuid'],
            // A line without a product is an amount typed at the till.
            'items.*.name' => ['nullable', 'required_without:items.*.variant_id', 'string', 'max:160'],
            'items.*.quantity' => ['required', ...self::QUANTITY],
            'items.*.unit_price' => ['required', ...self::MONEY],
            'items.*.discount' => ['nullable', ...self::MONEY],
            'items.*.serials' => ['nullable', 'array', 'max:500'],
            'items.*.serials.*' => ['required', 'string', 'max:60'],
            'instalments' => ['nullable', 'array', 'max:60'],
            'instalments.*.due_on' => ['required', 'date_format:Y-m-d'],
            'instalments.*.amount' => ['required', ...self::MONEY, 'gt:0'],
            'payments' => ['nullable', 'array', 'max:6'],
            'payments.*.method' => ['required', Rule::enum(PaymentMethod::class)],
            'payments.*.amount' => ['required', ...self::MONEY],
            'payments.*.reference' => ['nullable', 'string', 'max:60'],
        ]);
        $sale = $this->sales->create($data);

        return $this->data($this->detail($sale), $sale->wasRecentlyCreated ? 201 : 200);
    }

    /** People of this branch who earn a share of their sales, for the till to choose from. Their wages stay private. */
    public function sellers(Request $request)
    {
        $workers = Worker::where('is_active', true)->whereNotNull('commission_rate')
            ->where(fn ($q) => $q->whereNull('branch_id')->orWhere('branch_id', $this->context->branch()->id))->orderBy('name')->get();

        return $this->data($workers->map(fn (Worker $w) => $w->only('id', 'name') + ['me' => $w->user_id === $request->user()->id])->all());
    }

    /** What the return is worth, so the shopkeeper sees the amount before handing over money. */
    public function returnQuote(Request $request, Sale $sale, SaleReturnService $returns)
    {
        $plan = $returns->plan($sale, $request->validate($this->returnRules()));

        return $this->data(array_map(strval(...), array_intersect_key($plan, array_flip(['total', 'credited', 'refunded']))));
    }

    public function return(Request $request, Sale $sale, SaleReturnService $returns)
    {
        $returns->create($sale, $request->validate($this->returnRules() + [
            'client_id' => ['required', 'uuid'],
            'method' => ['required', Rule::enum(PaymentMethod::class)],
            'restock' => ['required', 'boolean'],
            'reason' => ['required', 'string', 'max:255'],
        ]));

        return $this->data($this->detail($sale->fresh()), 201);
    }

    /** The owner has seen what an offline sale broke. The flags stay on the record. */
    public function review(Request $request, Sale $sale, Audit $audit)
    {
        if ($sale->flags && ! $sale->reviewed_at) {
            $sale->update(['reviewed_at' => now(), 'reviewed_by' => $request->user()->id]);
            $audit->record('sale.reviewed', $sale, ['number' => $sale->number, 'flags' => array_column($sale->flags, 'code')]);
        }

        return $this->data($this->detail($sale));
    }

    private function returnRules(): array
    {
        return [
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*.sale_item_id' => ['required', 'uuid', 'distinct'],
            'items.*.quantity' => ['required', ...self::QUANTITY],
            'items.*.serials' => ['nullable', 'array', 'max:500'],
            'items.*.serials.*' => ['required', 'string', 'max:60'],
            'settle' => ['required', 'in:due_first,refund'],
        ];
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
        $sale->load(['branch', 'worker:id,name', 'customer', 'user', 'items', 'payments', 'returns.user', 'returns.items']);
        $returned = app(SaleReturnService::class)->returned($sale->items->pluck('id')->all());
        $row = $this->summary($sale) + $sale->only('subtotal', 'item_discount', 'invoice_discount', 'change', 'vat', 'vat_invoice_number') + [
            'shop' => $this->letterhead($sale->branch),
            'branch' => $sale->branch->only('id', 'name'),
            'seller' => $sale->worker?->name,
            'customer_phone' => $sale->customer?->phone,
            'items' => $sale->items->map(fn ($i) => $i->only('id', 'name', 'unit', 'quantity', 'unit_price', 'discount', 'line_total') + ['serials' => $i->serials ?? [], 'warranty_until' => $i->warranty_until?->toDateString()] + ['returned' => $returned[$i->id]->quantity ?? '0.000'])->all(),
            'returns' => $sale->returns->map(fn ($r) => $r->only('id', 'number', 'total', 'credited', 'refunded', 'method', 'restocked', 'reason', 'occurred_at') + ['user' => $r->user->name, 'serials' => $r->items->flatMap(fn ($i) => $i->serials ?? [])->values()->all()])->all(),
            'instalments' => $sale->instalments()->exists() ? app(InstalmentService::class)->parts($sale->id) : [],
            'delivery' => $sale->deliveries()->whereNotIn('status', ['returned', 'cancelled'])->first()?->present(),
            'synced_at' => $sale->synced_at,
            'flags' => $this->context->can(Permission::ReverseSale) ? ($sale->flags ?? []) : [],
            'reviewed_at' => $sale->reviewed_at,
            'payments' => $sale->payments->where('direction', 'in')->map->only('method', 'amount', 'reference')->values()->all(),
        ];
        if ($this->context->can(Permission::ViewReports)) {
            $row['cost'] = $sale->cost;
        }

        return $row;
    }
}
