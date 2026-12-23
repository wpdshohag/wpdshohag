<?php

namespace App\Models;

use App\Enums\PaymentMethod;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PurchaseReturn extends TenantModel
{
    public const UPDATED_AT = null;

    protected function casts(): array
    {
        return ['total' => 'decimal:2', 'credited' => 'decimal:2', 'refunded' => 'decimal:2', 'cost' => 'decimal:2', 'vat_credit' => 'decimal:2', 'method' => PaymentMethod::class, 'occurred_at' => 'datetime'];
    }

    public function items(): HasMany
    {
        return $this->hasMany(PurchaseReturnItem::class)->orderBy('id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
