<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class SubscriptionInvoice extends PlatformModel
{
    protected function casts(): array
    {
        return ['monthly_price' => 'decimal:2', 'amount' => 'decimal:2', 'period_from' => 'datetime', 'period_until' => 'datetime', 'paid_at' => 'datetime'];
    }

    public function plan(): BelongsTo
    {
        return $this->belongsTo(Plan::class);
    }

    public function payments(): HasMany
    {
        return $this->hasMany(SubscriptionPayment::class, 'invoice_id');
    }
}
