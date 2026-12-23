<?php

namespace App\Models;

class SaleReturnItem extends TenantModel
{
    public $timestamps = false;

    protected function casts(): array
    {
        return ['quantity' => 'decimal:3', 'amount' => 'decimal:2', 'cost' => 'decimal:2', 'vat' => 'decimal:2', 'serials' => 'array'];
    }
}
