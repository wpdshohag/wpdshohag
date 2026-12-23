<?php

namespace App\Models;

use App\Enums\PaymentMethod;

class Payment extends TenantModel
{
    public const UPDATED_AT = null;

    protected function casts(): array
    {
        return ['amount' => 'decimal:2', 'method' => PaymentMethod::class, 'occurred_at' => 'datetime'];
    }
}
