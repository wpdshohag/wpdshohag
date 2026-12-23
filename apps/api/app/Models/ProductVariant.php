<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

class ProductVariant extends TenantModel
{
    use SoftDeletes;

    protected function casts(): array
    {
        return ['sale_price' => 'decimal:2', 'wholesale_price' => 'decimal:2', 'min_stock' => 'decimal:3'];
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class)->withTrashed();
    }
}
