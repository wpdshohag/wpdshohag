<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StockMovement extends TenantModel
{
    public const UPDATED_AT = null;

    protected function casts(): array
    {
        return ['quantity' => 'decimal:3', 'value' => 'decimal:2', 'balance_after' => 'decimal:3', 'occurred_at' => 'datetime'];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
