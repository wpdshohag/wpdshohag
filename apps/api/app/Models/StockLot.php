<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StockLot extends TenantModel
{
    protected function casts(): array
    {
        return ['quantity' => 'decimal:3', 'expires_on' => 'date:Y-m-d'];
    }

    public function variant(): BelongsTo
    {
        return $this->belongsTo(ProductVariant::class)->withTrashed();
    }
}
