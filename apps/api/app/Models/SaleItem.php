<?php

namespace App\Models;

class SaleItem extends TenantModel
{
    public $timestamps = false;

    protected function casts(): array
    {
        return ['quantity' => 'decimal:3', 'unit_price' => 'decimal:2', 'discount' => 'decimal:2', 'line_total' => 'decimal:2', 'cost' => 'decimal:2', 'vat' => 'decimal:2', 'vat_rate' => 'decimal:2', 'net' => 'decimal:2', 'serials' => 'array', 'warranty_until' => 'date:Y-m-d'];
    }
}
