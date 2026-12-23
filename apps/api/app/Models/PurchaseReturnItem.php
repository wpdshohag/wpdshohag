<?php

namespace App\Models;

class PurchaseReturnItem extends TenantModel
{
    public $timestamps = false;

    protected function casts(): array
    {
        return ['quantity' => 'decimal:3', 'amount' => 'decimal:2', 'serials' => 'array'];
    }
}
