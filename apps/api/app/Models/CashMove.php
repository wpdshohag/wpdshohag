<?php

namespace App\Models;

use App\Enums\PaymentMethod;

class CashMove extends TenantModel
{
    public const UPDATED_AT = null;

    protected function casts(): array
    {
        return ['amount' => 'decimal:2', 'method' => PaymentMethod::class, 'to_method' => PaymentMethod::class, 'occurred_at' => 'datetime'];
    }
}
