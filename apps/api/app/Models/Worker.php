<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** Someone the shop pays. They may or may not have a login. */
class Worker extends TenantModel
{
    protected function casts(): array
    {
        return ['monthly_salary' => 'decimal:2', 'commission_rate' => 'decimal:2', 'joined_on' => 'date', 'is_active' => 'boolean'];
    }

    public function entries(): HasMany
    {
        return $this->hasMany(PayEntry::class);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }
}
