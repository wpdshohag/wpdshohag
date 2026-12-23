<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Serial extends TenantModel
{
    public function variant(): BelongsTo
    {
        return $this->belongsTo(ProductVariant::class)->withTrashed();
    }
}
