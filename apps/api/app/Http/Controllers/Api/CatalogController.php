<?php

namespace App\Http\Controllers\Api;

use App\Enums\Permission;
use App\Http\Controllers\Controller;
use App\Models\Inventory;
use App\Models\ProductCategory;
use App\Models\ProductVariant;
use App\Models\StockMovement;
use App\Services\Audit;
use App\Services\Billing\Entitlements;
use App\Services\MoneyService;
use App\Services\RecordService;
use App\Services\ReportService;
use App\Services\Serials;
use App\Support\Decimal;
use App\Support\Phone;
use App\Support\TenantContext;
use Brick\Math\RoundingMode;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class CatalogController extends Controller
{
    public function __construct(private TenantContext $context) {}

    public function categories()
    {
        return $this->data(ProductCategory::orderBy('name')->get(['id', 'name']));
    }

    public function index(Request $request, ReportService $reports)
    {
        $filters = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'category_id' => ['nullable', 'uuid'],
            'filter' => ['nullable', 'in:low,inactive'],
            'sort' => ['nullable', 'in:popular'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:500'],
        ]);
        $page = ProductVariant::query()->with(['product.category'])
            ->join('products', 'products.id', '=', 'product_variants.product_id')->select('product_variants.*')
            ->where('products.is_active', ($filters['filter'] ?? null) !== 'inactive')
            ->when($filters['category_id'] ?? null, fn ($q, $id) => $q->where('products.category_id', $id))
            ->when(($filters['filter'] ?? null) === 'low', fn ($q) => $q->whereIn('product_variants.id', $reports->lowStock()->select('v.id')))
            ->when($filters['search'] ?? null, function ($q, $search) {
                $like = '%'.addcslashes($search, '%_\\').'%';
                $digits = Phone::latinDigits($like);
                $q->where(fn ($q) => $q->where('products.name', 'ilike', $like)->orWhere('products.name_alt', 'ilike', $like)
                    ->orWhere('product_variants.sku', 'ilike', $digits)->orWhere('product_variants.barcode', Phone::latinDigits($search))
                    ->orWhereRaw("products.name || ' ' || coalesce(product_variants.label, '') ilike ?", [$like])
                    ->orWhereExists(fn ($s) => $s->from('serials')->whereColumn('serials.variant_id', 'product_variants.id')->where('serials.serial', mb_strtoupper($search))->where('serials.status', Serials::IN_STOCK)));
            })
            // The till shows what this shop sells most often first.
            ->when(($filters['sort'] ?? null) === 'popular', fn ($q) => $q
                ->leftJoinSub($reports->saleCounts(30), 'popular', 'popular.variant_id', '=', 'product_variants.id')
                ->orderByRaw('coalesce(popular.times, 0) DESC'))
            ->orderBy('products.name')->orderBy('products.id')->orderBy('product_variants.id')->paginate($filters['per_page'] ?? 30);
        $stock = $this->stockFor($page->pluck('id')->all());

        return $this->page($page, fn (ProductVariant $v) => $this->present($v, $stock[$v->id] ?? null));
    }

    public function show(ProductVariant $variant)
    {
        return $this->data($this->one($variant->id));
    }

    public function store(Request $request, RecordService $records)
    {
        $variant = $records->product($request->validate(self::createRules() + [
            'variants' => ['nullable', 'array', 'max:60'],
            'variants.*.label' => ['required', 'string', 'max:80'],
            'variants.*.sale_price' => ['nullable', ...self::MONEY],
            'variants.*.barcode' => ['nullable', 'string', 'max:60'],
            'variants.*.opening_stock' => ['nullable', 'numeric', 'min:0', 'max:9999999', 'regex:/^\d+(\.\d{1,3})?$/'],
        ]));

        return $this->data($this->one($variant->id), 201);
    }

    public function update(Request $request, ProductVariant $variant, Audit $audit, RecordService $records, Entitlements $plan)
    {
        $data = $request->validate(self::rules('sometimes') + ['is_active' => ['sometimes', 'boolean'], 'label' => ['nullable', 'string', 'max:80']]);
        $records->assertCodesFree($data, $variant->id);
        if (($data['is_active'] ?? false) && ! $variant->product->is_active) {
            $plan->assertRoomForProduct();
        }

        DB::transaction(function () use ($data, $variant, $audit, $records) {
            $product = $variant->product;
            if (array_key_exists('label', $data)) {
                $records->assertLabelFree($product, $data['label'], $variant->id);
            }
            $product->fill(array_intersect_key($data, array_flip(['name', 'name_alt', 'unit', 'is_active', 'tracks_expiry', 'tracks_serials', 'warranty_months', 'vat_rate'])));
            if (array_key_exists('category', $data)) {
                $product->category_id = $records->categoryId($data['category']);
            }
            $variant->fill(array_intersect_key($data, array_flip(['label', 'sku', 'barcode', 'sale_price', 'wholesale_price', 'min_stock'])));
            if (array_key_exists('min_stock', $data) && $data['min_stock'] === null) {
                $variant->min_stock = 0;
            }
            $old = $variant->getOriginal('sale_price');
            $priceChanged = $variant->isDirty('sale_price');
            $product->save();
            $variant->save();
            if ($priceChanged) {
                $audit->record('product.price_changed', $product, ['name' => $product->name, 'from' => $old, 'to' => $variant->sale_price]);
            }
        });

        return $this->data($this->one($variant->id));
    }

    /** Another size or colour of the same product. */
    public function addVariant(Request $request, ProductVariant $variant, RecordService $records)
    {
        $data = $request->validate(['label' => ['required', 'string', 'max:80']] + array_intersect_key(self::createRules(), array_flip(['sku', 'barcode', 'sale_price', 'min_stock', 'opening_stock', 'purchase_cost', 'expires_on', 'batch_no'])));
        $new = DB::transaction(fn () => $records->variant($variant->product, $data));

        return $this->data($this->one($new->id), 201);
    }

    public function barcode(ProductVariant $variant, RecordService $records)
    {
        $records->giveBarcode($variant);

        return $this->data($this->one($variant->id));
    }

    public function count(Request $request, ProductVariant $variant, MoneyService $money)
    {
        $data = $request->validate([
            'quantity' => ['required', 'numeric', 'min:0', 'max:9999999', 'regex:/^\d+(\.\d{1,3})?$/'],
            'reason' => ['required', 'string', 'max:255'],
        ]);
        $money->countStock($variant, (string) $data['quantity'], $data['reason']);

        return $this->data($this->one($variant->id));
    }

    public function movements(ProductVariant $variant)
    {
        $page = StockMovement::with('user:id,name')->where('variant_id', $variant->id)->where('branch_id', $this->context->branch()->id)->latest()->orderByDesc('id')->paginate(30);

        return $this->page($page, fn (StockMovement $m) => $m->only('id', 'type', 'quantity', 'value', 'balance_after', 'reason', 'occurred_at') + ['user' => $m->user->name]);
    }

    /** Rules for a new product, shared with the import. */
    public static function createRules(): array
    {
        return self::rules('required') + [
            'opening_stock' => ['nullable', 'numeric', 'min:0', 'max:9999999', 'regex:/^\d+(\.\d{1,3})?$/'],
            'purchase_cost' => ['nullable', 'required_with:opening_stock', ...self::MONEY],
            'expires_on' => ['nullable', 'date_format:Y-m-d'],
            'batch_no' => ['nullable', 'string', 'max:60'],
        ];
    }

    private static function rules(string $presence): array
    {
        return [
            'name' => [$presence, 'string', 'max:160'],
            'name_alt' => ['nullable', 'string', 'max:160'],
            'unit' => [$presence, 'string', 'max:20'],
            'category' => ['nullable', 'string', 'max:80'],
            'sku' => ['nullable', 'string', 'max:60'],
            'barcode' => ['nullable', 'string', 'max:60'],
            'sale_price' => [$presence, ...self::MONEY],
            'wholesale_price' => ['nullable', ...self::MONEY],
            'min_stock' => ['nullable', 'numeric', 'min:0', 'max:9999999', 'regex:/^\d+(\.\d{1,3})?$/'],
            'tracks_expiry' => ['sometimes', 'boolean'],
            'tracks_serials' => ['sometimes', 'boolean'],
            'warranty_months' => ['nullable', 'integer', 'min:1', 'max:240'],
            'vat_rate' => ['nullable', ...self::VAT_RATE],
        ];
    }

    private function stockFor(array $variantIds): array
    {
        return Inventory::where('branch_id', $this->context->branch()->id)->whereIn('variant_id', $variantIds)->get()->keyBy('variant_id')->all();
    }

    /** What the other open branches have of it. Everyone may know, so a customer can be sent there. */
    private function elsewhere(string $variantId): array
    {
        return ! $this->context->severalBranches() ? [] : Inventory::join('branches as b', 'b.id', '=', 'inventory.branch_id')
            ->where('inventory.variant_id', $variantId)->where('inventory.branch_id', '<>', $this->context->branch()->id)->where('inventory.quantity', '>', 0)
            ->where('b.is_active', true)->orderBy('b.name')->toBase()->get(['b.id', 'b.name', 'inventory.quantity'])->all();
    }

    private function one(string $id): array
    {
        $variant = ProductVariant::with('product.category')->findOrFail($id);

        return $this->present($variant, $this->stockFor([$id])[$id] ?? null) + ['elsewhere' => $this->elsewhere($id)];
    }

    private function present(ProductVariant $variant, ?Inventory $stock): array
    {
        $row = $variant->only('id', 'product_id', 'label', 'sku', 'barcode', 'sale_price', 'wholesale_price', 'min_stock')
            + $variant->product->only('tracks_expiry', 'tracks_serials', 'warranty_months') + [
                'base_name' => $variant->product->name,
                'name' => trim($variant->product->name.' '.$variant->label),
                'name_alt' => $variant->product->name_alt,
                'unit' => $variant->product->unit,
                'is_active' => $variant->product->is_active,
                'vat_rate' => $variant->product->vat_rate,
                'category' => $variant->product->category?->only('id', 'name'),
                'stock' => $stock->quantity ?? '0.000',
            ];
        if ($this->context->can(Permission::ViewCost)) {
            $quantity = Decimal::of($stock->quantity ?? 0);
            $row['stock_value'] = $stock->value ?? '0.00';
            $row['average_cost'] = $quantity->isPositive()
                ? (string) Decimal::of($stock->value)->dividedBy($quantity, 2, RoundingMode::HalfUp)
                : (string) Decimal::money($stock->last_unit_cost ?? 0);
        }

        return $row;
    }
}
