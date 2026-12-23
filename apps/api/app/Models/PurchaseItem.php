<?php

namespace App\Models;

class PurchaseItem extends TenantModel
{
    public $timestamps = false;

    protected function casts(): array
    {
        return ['quantity' => 'decimal:3', 'unit_cost' => 'decimal:2', 'line_total' => 'decimal:2', 'landed_value' => 'decimal:2', 'vat_rate' => 'decimal:2', 'vat' => 'decimal:2', 'vat_credit' => 'decimal:2', 'serials' => 'array', 'expires_on' => 'date:Y-m-d'];
    }
}
