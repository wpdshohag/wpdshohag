<?php

namespace App\Services;

use App\Enums\Permission;
use App\Exceptions\DomainRuleException;
use App\Models\Customer;
use App\Models\ProductVariant;
use App\Models\Quote;
use App\Models\QuoteItem;
use App\Support\Decimal;
use App\Support\TenantContext;
use Brick\Math\RoundingMode;
use Carbon\CarbonInterface;

/** Written price offers. A sale made from one keeps the promised prices, even if the shop's prices rose since. */
final class QuoteService
{
    public function __construct(private TenantContext $context, private Documents $documents, private Audit $audit) {}

    /**
     * @param  array{client_id: string, customer_id?: ?string, customer_name?: ?string, customer_phone?: ?string, discount?: ?string, valid_until: string,
     *     note?: ?string, items: list<array{variant_id?: ?string, name?: ?string, quantity: string, unit_price: string}>}  $data
     */
    public function create(array $data): Quote
    {
        return $this->documents->once(Quote::class, $data['client_id'], $data, function (string $hash) use ($data) {
            $variants = ProductVariant::with('product')->whereIn('id', array_filter(array_column($data['items'], 'variant_id')))->get()->keyBy('id');
            $lines = [];
            foreach ($data['items'] as $position => $item) {
                $price = Decimal::money($item['unit_price']);
                $variant = null;
                if ($id = $item['variant_id'] ?? null) {
                    $variant = $variants->get($id);
                    if (! $variant || ! $variant->product->is_active) {
                        throw new DomainRuleException('product_unavailable', 'A product in this list is no longer sold.', 409, ['variant_id' => $id]);
                    }
                    // A special price is a discount under another name, so it takes the same right.
                    if (! $price->isEqualTo($variant->sale_price) && ! $this->context->can(Permission::DiscountFreely)) {
                        throw new DomainRuleException('price_changed', "The price of {$variant->product->name} has changed.", 409, ['variant_id' => $id, 'name' => $variant->product->name, 'price' => $variant->sale_price]);
                    }
                }
                $quantity = Decimal::of($item['quantity']);
                $lines[] = [
                    'variant_id' => $variant?->id, 'position' => $position, 'name' => $variant ? trim($variant->product->name.' '.$variant->label) : $item['name'],
                    'unit' => $variant?->product->unit ?? 'pc', 'quantity' => (string) $quantity, 'unit_price' => (string) $price, 'line_total' => (string) Decimal::money($price->multipliedBy($quantity)),
                ];
            }
            $subtotal = Decimal::sum(array_column($lines, 'line_total'));
            $discount = Decimal::money($data['discount'] ?? 0);
            if ($discount->isGreaterThan($subtotal)) {
                throw new DomainRuleException('discount_too_large', 'A discount is larger than the price.');
            }
            $limit = $this->context->tenant()->cashier_discount_limit;
            $allowed = $subtotal->multipliedBy($limit)->dividedBy(100, 2, RoundingMode::Down);
            if (! $this->context->can(Permission::DiscountFreely) && $discount->isGreaterThan($allowed)) {
                throw new DomainRuleException('discount_over_limit', "Your discount limit is {$limit}%.", 403, ['limit_percent' => $limit, 'allowed' => (string) $allowed]);
            }
            $customer = isset($data['customer_id'])
                ? (Customer::find($data['customer_id']) ?? throw new DomainRuleException('customer_not_found', 'The customer was not found.', 404))
                : null;

            $quote = Quote::create([
                'branch_id' => $this->context->branch()->id, 'user_id' => auth()->id(), 'client_id' => $data['client_id'], 'client_hash' => $hash,
                'number' => $this->documents->nextNumber('quote', 'Q'), 'customer_id' => $customer?->id,
                'customer_name' => $customer ? null : ($data['customer_name'] ?? null), 'customer_phone' => $customer ? null : ($data['customer_phone'] ?? null),
                'subtotal' => (string) $subtotal, 'discount' => (string) $discount, 'total' => (string) $subtotal->minus($discount),
                'valid_until' => $data['valid_until'], 'note' => $data['note'] ?? null, 'status' => 'open', 'occurred_at' => now(),
            ]);
            foreach ($lines as $line) {
                QuoteItem::create(['quote_id' => $quote->id] + $line);
            }

            return $quote;
        });
    }

    /** Gives a promise more time, or takes it back. */
    public function update(Quote $quote, array $data): Quote
    {
        if ($quote->status !== 'open') {
            throw new DomainRuleException('quote_closed', 'This quotation is already used or cancelled.', 409, ['number' => $quote->number]);
        }
        $quote->update($data);
        $this->audit->record('quote.updated', $quote, ['number' => $quote->number] + $data);

        return $quote;
    }

    /** The quotation a sale is made from, locked so it is used once. $refuse throws, or flags a sale that already happened offline. */
    public function forSale(?string $id, CarbonInterface $soldAt, callable $refuse): ?Quote
    {
        if (! $id) {
            return null;
        }
        $quote = Quote::with('items')->whereKey($id)->lockForUpdate()->first() ?? throw new DomainRuleException('quote_not_found', 'The quotation was not found.', 404);
        if ($quote->status !== 'open') {
            $refuse(new DomainRuleException('quote_closed', 'This quotation is already used or cancelled.', 409, ['number' => $quote->number]));

            return null;
        }
        if ($quote->valid_until->toDateString() < $soldAt->copy()->setTimezone($this->context->tenant()->timezone)->toDateString()) {
            $refuse(new DomainRuleException('quote_expired', 'The time of this quotation is over.', 409, ['number' => $quote->number, 'valid_until' => $quote->valid_until->toDateString()]));
        }

        return $quote;
    }
}
