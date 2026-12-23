<?php

namespace App\Models;

use App\Enums\PaymentMethod;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** Money a courier handed over for several deliveries at once. */
class CourierSettlement extends TenantModel
{
    protected function casts(): array
    {
        return ['gross' => 'decimal:2', 'charge' => 'decimal:2', 'received' => 'decimal:2', 'method' => PaymentMethod::class, 'occurred_at' => 'datetime'];
    }

    public function deliveries(): HasMany
    {
        return $this->hasMany(Delivery::class, 'settlement_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
