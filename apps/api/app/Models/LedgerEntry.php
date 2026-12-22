<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

class LedgerEntry extends TenantModel
{
    public $timestamps = false;

    protected function casts(): array
    {
        return ['debit' => 'decimal:2', 'credit' => 'decimal:2'];
    }

    public function journal(): BelongsTo
    {
        return $this->belongsTo(JournalEntry::class, 'journal_entry_id');
    }
}
