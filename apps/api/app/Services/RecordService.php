<?php

namespace App\Services;

use App\Exceptions\DomainRuleException;
use App\Models\Customer;
use App\Models\Product;
use App\Models\ProductCategory;
use App\Models\ProductVariant;
use App\Models\Supplier;
use App\Services\Billing\Entitlements;
use Illuminate\Support\Facades\DB;

/** Creates products, customers and suppliers with their opening balances, for one form or a whole imported list. */
final class RecordService
{
    public function __construct(private MoneyService $money, private Audit $audit, private Documents $documents, private Entitlements $plan) {}

    /** One product with one price, or one with several sizes or colours that each have their own price, barcode and stock. */
    public function product(array $data): ProductVariant
    {
        $this->plan->assertRoomForProduct();

        return DB::transaction(function () use ($data) {
            $product = Product::create([
                'name' => $data['name'], 'name_alt' => $data['name_alt'] ?? null, 'unit' => $data['unit'],
                'category_id' => $this->categoryId($data['category'] ?? null), 'is_active' => true,
                'tracks_expiry' => $data['tracks_expiry'] ?? false, 'tracks_serials' => $data['tracks_serials'] ?? false, 'warranty_months' => $data['warranty_months'] ?? null,
                'vat_rate' => $data['vat_rate'] ?? null,
            ]);
            $first = null;
            foreach (($data['variants'] ?? []) ?: [[]] as $own) {
                $variant = $this->variant($product, array_filter($own, fn ($value) => $value !== null) + array_diff_key($data, $own ? ['sku' => 0, 'barcode' => 0, 'opening_stock' => 0] : []));
                $first ??= $variant;
            }
            $this->audit->record('product.created', $product, ['name' => $product->name]);

            return $first;
        });
    }

    /** Adds one size or colour. */
    public function variant(Product $product, array $data): ProductVariant
    {
        $this->assertCodesFree($data);
        $label = filled($data['label'] ?? null) ? trim($data['label']) : null;
        $this->assertLabelFree($product, $label);
        $variant = ProductVariant::create([
            'product_id' => $product->id, 'label' => $label,
            'sku' => $data['sku'] ?? null, 'barcode' => $data['barcode'] ?? null,
            'sale_price' => $data['sale_price'], 'wholesale_price' => $data['wholesale_price'] ?? null,
            'min_stock' => $data['min_stock'] ?? 0,
        ]);
        $this->money->openingStock($variant, (string) ($data['opening_stock'] ?? 0), (string) ($data['purchase_cost'] ?? 0), $data['expires_on'] ?? null, $data['batch_no'] ?? null);

        return $variant;
    }

    /** Two sizes of one product with the same name could not be told apart at the till. */
    public function assertLabelFree(Product $product, ?string $label, ?string $exceptId = null): void
    {
        if ($product->variants()->whereRaw("lower(coalesce(label, '')) = ?", [mb_strtolower(trim($label ?? ''))])->when($exceptId, fn ($q) => $q->whereKeyNot($exceptId))->exists()) {
            throw new DomainRuleException('variant_exists', 'This size or colour is already there.', 409, ['label' => $label ?? '']);
        }
    }

    /** A barcode for goods that came without one. Numbers starting with 2 are kept for use inside a shop, so they never clash with a maker's code. */
    public function giveBarcode(ProductVariant $variant): void
    {
        DB::transaction(function () use ($variant) {
            $variant = ProductVariant::whereKey($variant->id)->lockForUpdate()->firstOrFail();
            while (blank($variant->barcode)) {
                $digits = '20'.str_pad(substr($this->documents->nextNumber('barcode', ''), 1), 10, '0', STR_PAD_LEFT);
                $sum = 0;
                foreach (str_split($digits) as $i => $digit) {
                    $sum += $digit * ($i % 2 ? 3 : 1);
                }
                $code = $digits.(10 - $sum % 10) % 10;
                if (! ProductVariant::where('barcode', $code)->exists()) {
                    $variant->update(['barcode' => $code]);
                }
            }
        });
    }

    /** @param class-string<Customer|Supplier> $model */
    public function party(string $model, array $data): Customer|Supplier
    {
        $this->assertPhoneFree($model, $data['phone'] ?? null);

        return DB::transaction(function () use ($model, $data) {
            $party = $model::create(collect($data)->except('opening_balance')->all());
            $opening = (string) ($data['opening_balance'] ?? 0);
            $party instanceof Customer ? $this->money->openingDue($party, $opening) : $this->money->openingPayable($party, $opening);
            $this->audit->record(strtolower(class_basename($model)).'.created', $party, ['name' => $party->name, 'opening_balance' => $opening]);

            return $party;
        });
    }

    public function assertCodesFree(array $data, ?string $exceptId = null): void
    {
        foreach (['barcode', 'sku'] as $field) {
            if (filled($data[$field] ?? null) && ProductVariant::where($field, $data[$field])->when($exceptId, fn ($q) => $q->whereKeyNot($exceptId))->exists()) {
                throw new DomainRuleException("{$field}_taken", "Another product already uses this {$field}.", 409);
            }
        }
    }

    public function assertPhoneFree(string $model, ?string $phone, ?string $exceptId = null): void
    {
        $existing = $phone ? $model::where('phone', $phone)->when($exceptId, fn ($q) => $q->whereKeyNot($exceptId))->first() : null;
        if ($existing) {
            throw new DomainRuleException('party_exists', 'This phone number is already saved.', 409, $existing->only('id', 'name'));
        }
    }

    public function categoryId(?string $name): ?string
    {
        return filled($name) ? ProductCategory::firstOrCreate(['name' => trim($name)])->id : null;
    }
}
