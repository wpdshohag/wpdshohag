<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CashCount extends TenantModel
{
    public const UPDATED_AT = null;

    protected function casts(): array
    {
        return ['expected' => 'decimal:2', 'counted' => 'decimal:2', 'difference' => 'decimal:2', 'occurred_at' => 'datetime'];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
