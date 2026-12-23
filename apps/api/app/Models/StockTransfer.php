<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** Goods that went from one branch to another. */
class StockTransfer extends TenantModel
{
    public const UPDATED_AT = null;

    protected function casts(): array
    {
        return ['value' => 'decimal:2', 'occurred_at' => 'datetime'];
    }

    public function items(): HasMany
    {
        return $this->hasMany(StockTransferItem::class)->orderBy('id');
    }

    public function from(): BelongsTo
    {
        return $this->belongsTo(Branch::class, 'branch_id');
    }

    public function to(): BelongsTo
    {
        return $this->belongsTo(Branch::class, 'to_branch_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
