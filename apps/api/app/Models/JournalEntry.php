<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\HasMany;

class JournalEntry extends TenantModel
{
    public const UPDATED_AT = null;

    protected function casts(): array
    {
        return ['occurred_at' => 'datetime'];
    }

    public function lines(): HasMany
    {
        return $this->hasMany(LedgerEntry::class);
    }
}
