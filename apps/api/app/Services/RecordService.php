<?php

namespace App\Services;

use App\Exceptions\DomainRuleException;
use App\Models\Customer;
use App\Models\Product;
use App\Models\ProductCategory;
use App\Models\ProductVariant;
use App\Models\Supplier;
use Illuminate\Support\Facades\DB;

/** Creates products, customers and suppliers with their opening balances, for one form or a whole imported list. */
final class RecordService
{
    public function __construct(private MoneyService $money, private Audit $audit) {}

    public function product(array $data): ProductVariant
    {
        $this->assertCodesFree($data);

        return DB::transaction(function () use ($data) {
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
            $this->money->openingStock($variant, (string) ($data['opening_stock'] ?? 0), (string) ($data['purchase_cost'] ?? 0));
            $this->audit->record('product.created', $product, ['name' => $product->name]);

            return $variant;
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
