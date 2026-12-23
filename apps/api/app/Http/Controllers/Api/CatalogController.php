<?php

namespace App\Http\Controllers\Api;

use App\Enums\Permission;
use App\Exceptions\DomainRuleException;
use App\Http\Controllers\Controller;
use App\Models\Inventory;
use App\Models\Product;
use App\Models\ProductCategory;
use App\Models\ProductVariant;
use App\Models\StockMovement;
use App\Services\Audit;
use App\Services\MoneyService;
use App\Services\ReportService;
use App\Support\Decimal;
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
                $q->where(fn ($q) => $q->where('products.name', 'ilike', $like)->orWhere('products.name_alt', 'ilike', $like)
                    ->orWhere('product_variants.sku', 'ilike', $like)->orWhere('product_variants.barcode', $search));
            })
            // The till shows what this shop sells most often first.
            ->when(($filters['sort'] ?? null) === 'popular', fn ($q) => $q
                ->leftJoinSub($reports->saleCounts(30), 'popular', 'popular.variant_id', '=', 'product_variants.id')
                ->orderByRaw('coalesce(popular.times, 0) DESC'))
            ->orderBy('products.name')->orderBy('product_variants.id')->paginate($filters['per_page'] ?? 30);
        $stock = $this->stockFor($page->pluck('id')->all());

        return $this->page($page, fn (ProductVariant $v) => $this->present($v, $stock[$v->id] ?? null));
    }

    public function store(Request $request, MoneyService $money, Audit $audit)
    {
        $data = $request->validate($this->rules('required') + [
            'opening_stock' => ['nullable', 'numeric', 'min:0', 'max:9999999', 'regex:/^\d+(\.\d{1,3})?$/'],
            'purchase_cost' => ['nullable', 'required_with:opening_stock', ...self::MONEY],
        ]);
        $this->assertCodesFree($data);

        $variant = DB::transaction(function () use ($data, $money, $audit) {
            $product = Product::create([
                'name' => $data['name'], 'name_alt' => $data['name_alt'] ?? null, 'unit' => $data['unit'],
                'category_id' => $this->categoryId($data['category'] ?? null), 'is_active' => true,
            ]);
            $variant = ProductVariant::create([
                'product_id' => $product->id,
                'sku' => $data['sku'] ?? null, 'barcode' => $data['barcode'] ?? null,
                'sale_price' => $data['sale_price'], 'wholesale_price' => $data['wholesale_price'] ?? null,
                'min_stock' => $data['min_stock'] ?? 0,
            ]);
            $money->openingStock($variant, (string) ($data['opening_stock'] ?? 0), (string) ($data['purchase_cost'] ?? 0));
            $audit->record('product.created', $product, ['name' => $product->name]);

            return $variant;
        });

        return $this->data($this->one($variant->id), 201);
    }

    public function update(Request $request, ProductVariant $variant, Audit $audit)
    {
        $data = $request->validate($this->rules('sometimes') + ['is_active' => ['sometimes', 'boolean']]);
        $this->assertCodesFree($data, $variant->id);

        DB::transaction(function () use ($data, $variant, $audit) {
            $product = $variant->product;
            $product->fill(array_intersect_key($data, array_flip(['name', 'name_alt', 'unit', 'is_active'])));
            if (array_key_exists('category', $data)) {
                $product->category_id = $this->categoryId($data['category']);
            }
            $variant->fill(array_intersect_key($data, array_flip(['sku', 'barcode', 'sale_price', 'wholesale_price', 'min_stock'])));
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
        $page = StockMovement::with('user:id,name')->where('variant_id', $variant->id)->latest()->orderByDesc('id')->paginate(30);

        return $this->page($page, fn (StockMovement $m) => $m->only('id', 'type', 'quantity', 'value', 'balance_after', 'reason', 'occurred_at') + ['user' => $m->user->name]);
    }

    private function rules(string $presence): array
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
        ];
    }

    private function assertCodesFree(array $data, ?string $exceptId = null): void
    {
        foreach (['barcode', 'sku'] as $field) {
            if (filled($data[$field] ?? null) && ProductVariant::where($field, $data[$field])->when($exceptId, fn ($q) => $q->whereKeyNot($exceptId))->exists()) {
                throw new DomainRuleException("{$field}_taken", "Another product already uses this {$field}.", 409);
            }
        }
    }

    private function categoryId(?string $name): ?string
    {
        return filled($name) ? ProductCategory::firstOrCreate(['name' => trim($name)])->id : null;
    }

    private function stockFor(array $variantIds): array
    {
        return Inventory::where('branch_id', $this->context->branch()->id)->whereIn('variant_id', $variantIds)->get()->keyBy('variant_id')->all();
    }

    private function one(string $id): array
    {
        $variant = ProductVariant::with('product.category')->findOrFail($id);

        return $this->present($variant, $this->stockFor([$id])[$id] ?? null);
    }

    private function present(ProductVariant $variant, ?Inventory $stock): array
    {
        $row = $variant->only('id', 'sku', 'barcode', 'sale_price', 'wholesale_price', 'min_stock') + [
            'name' => trim($variant->product->name.' '.$variant->label),
            'name_alt' => $variant->product->name_alt,
            'unit' => $variant->product->unit,
            'is_active' => $variant->product->is_active,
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
