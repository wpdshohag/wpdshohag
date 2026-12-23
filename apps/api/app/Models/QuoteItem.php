<?php

namespace App\Models;

class QuoteItem extends TenantModel
{
    public $timestamps = false;

    protected function casts(): array
    {
        return ['quantity' => 'decimal:3', 'unit_price' => 'decimal:2', 'line_total' => 'decimal:2'];
    }
}
