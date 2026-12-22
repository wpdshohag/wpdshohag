<?php

namespace App\Models;

class Inventory extends TenantModel
{
    protected $table = 'inventory';

    protected function casts(): array
    {
        return ['quantity' => 'decimal:3', 'value' => 'decimal:2', 'last_unit_cost' => 'decimal:6'];
    }
}
