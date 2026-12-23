<?php

namespace App\Models;

class LotMovement extends TenantModel
{
    public const UPDATED_AT = null;

    protected function casts(): array
    {
        return ['quantity' => 'decimal:3'];
    }
}
