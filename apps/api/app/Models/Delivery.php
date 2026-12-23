<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One parcel for one sale: packed, sent, delivered, settled, or returned or cancelled. */
class Delivery extends TenantModel
{
    protected function casts(): array
    {
        return ['cod_amount' => 'decimal:2', 'sent_at' => 'datetime', 'delivered_at' => 'datetime', 'closed_at' => 'datetime'];
    }

    public function present(): array
    {
        return $this->only('id', 'sale_id', 'courier', 'tracking', 'recipient', 'phone', 'address', 'note', 'cod_amount', 'status', 'sent_at', 'delivered_at', 'closed_at', 'created_at');
    }

    public function sale(): BelongsTo
    {
        return $this->belongsTo(Sale::class);
    }
}
