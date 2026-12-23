<?php

namespace App\Http\Controllers\Api;

use App\Enums\Permission;
use App\Http\Controllers\Controller;
use App\Models\Quote;
use App\Services\QuoteService;
use App\Services\ReportService;
use App\Support\Phone;
use App\Support\TenantContext;
use Illuminate\Http\Request;

/** Quotations: written price offers that can become a sale. */
class QuoteController extends Controller
{
    public function __construct(private TenantContext $context, private QuoteService $quotes, private ReportService $reports) {}

    public function index(Request $request)
    {
        $filters = $request->validate(['search' => ['nullable', 'string', 'max:100'], 'status' => ['nullable', 'in:open,expired,sold,cancelled']]);
        $today = $this->reports->today();
        $page = Quote::with(['customer:id,name,phone', 'user:id,name', 'items'])->where('branch_id', $this->context->branch()->id)
            ->when(! $this->context->can(Permission::ViewAllSales), fn ($q) => $q->where('user_id', $request->user()->id))
            ->when($filters['status'] ?? null, fn ($q, $status) => match ($status) {
                'open' => $q->where('status', 'open')->where('valid_until', '>=', $today),
                'expired' => $q->where('status', 'open')->where('valid_until', '<', $today),
                default => $q->where('status', $status),
            })
            ->when($filters['search'] ?? null, function ($q, $search) {
                $like = '%'.addcslashes($search, '%_\\').'%';
                $digits = Phone::latinDigits($like);
                $q->where(fn ($q) => $q->where('number', 'ilike', $digits)->orWhere('customer_name', 'ilike', $like)->orWhere('customer_phone', 'like', $digits)
                    ->orWhereHas('customer', fn ($c) => $c->where('name', 'ilike', $like)->orWhere('phone', 'like', $digits)));
            })
            ->latest('occurred_at')->orderByDesc('id')->paginate(30);

        return $this->page($page, $this->summary(...));
    }

    public function show(Request $request, Quote $quote)
    {
        $this->assertVisible($request, $quote);

        return $this->data($this->detail($quote));
    }

    public function store(Request $request)
    {
        $this->normalizePhone($request, 'customer_phone');
        $quote = $this->quotes->create($request->validate([
            'client_id' => ['required', 'uuid'],
            'customer_id' => ['nullable', 'uuid', 'prohibits:customer_name,customer_phone'],
            'customer_name' => ['nullable', 'string', 'max:120'],
            'customer_phone' => ['nullable', self::phoneRule()],
            'discount' => ['nullable', ...self::MONEY],
            'valid_until' => ['required', 'date_format:Y-m-d', 'after_or_equal:'.$this->reports->today()],
            'note' => ['nullable', 'string', 'max:500'],
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*.variant_id' => ['nullable', 'uuid'],
            'items.*.name' => ['nullable', 'required_without:items.*.variant_id', 'string', 'max:160'],
            'items.*.quantity' => ['required', ...self::QUANTITY],
            'items.*.unit_price' => ['required', ...self::MONEY],
        ]));

        return $this->data($this->detail($quote), $quote->wasRecentlyCreated ? 201 : 200);
    }

    public function update(Request $request, Quote $quote)
    {
        $this->assertVisible($request, $quote);
        $data = $request->validate([
            'valid_until' => ['sometimes', 'date_format:Y-m-d', 'after_or_equal:'.$this->reports->today()],
            'status' => ['sometimes', 'in:cancelled'],
        ]);

        return $this->data($this->detail($this->quotes->update($quote, $data)));
    }

    private function assertVisible(Request $request, Quote $quote): void
    {
        abort_if(! $this->context->can(Permission::ViewAllSales) && $quote->user_id !== $request->user()->id, 404);
    }

    private function summary(Quote $quote): array
    {
        return $quote->only('id', 'number', 'total', 'sale_id', 'occurred_at') + [
            'status' => $quote->status === 'open' && $quote->valid_until->toDateString() < $this->reports->today() ? 'expired' : $quote->status,
            'valid_until' => $quote->valid_until->toDateString(),
            'customer_id' => $quote->customer_id,
            'customer' => $quote->customer->name ?? $quote->customer_name,
            'phone' => $quote->customer->phone ?? $quote->customer_phone,
            'user' => $quote->user->name,
            'products' => $quote->items->pluck('name')->all(),
        ];
    }

    private function detail(Quote $quote): array
    {
        return $this->summary($quote) + $quote->only('subtotal', 'discount', 'note') + [
            'shop' => $this->letterhead($quote->branch),
            'items' => $quote->items->map(fn ($i) => $i->only('id', 'variant_id', 'name', 'unit', 'quantity', 'unit_price', 'line_total'))->all(),
        ];
    }
}
