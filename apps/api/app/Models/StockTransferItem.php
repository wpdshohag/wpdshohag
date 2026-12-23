<?php

namespace App\Models;

class StockTransferItem extends TenantModel
{
    public $timestamps = false;

    protected function casts(): array
    {
        return ['quantity' => 'decimal:3', 'value' => 'decimal:2', 'serials' => 'array'];
    }
}
