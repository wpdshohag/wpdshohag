<?php

namespace App\Models;

use App\Support\Decimal;
use Brick\Math\BigDecimal;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** Prices a shop promised to someone until a day. It moves no goods and no money. */
class Quote extends TenantModel
{
    protected function casts(): array
    {
        return ['subtotal' => 'decimal:2', 'discount' => 'decimal:2', 'total' => 'decimal:2', 'valid_until' => 'date', 'occurred_at' => 'datetime'];
    }

    /** Whether this price was promised for at least this much of the product. */
    public function promises(string $variantId, BigDecimal $price, BigDecimal $quantity): bool
    {
        $offered = $this->items->where('variant_id', $variantId)->filter(fn (QuoteItem $i) => $price->isEqualTo($i->unit_price));

        return $offered->isNotEmpty() && ! $quantity->isGreaterThan($offered->reduce(fn (BigDecimal $sum, QuoteItem $i) => $sum->plus($i->quantity), Decimal::of(0)));
    }

    public function items(): HasMany
    {
        return $this->hasMany(QuoteItem::class)->orderBy('position');
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class)->withTrashed();
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
