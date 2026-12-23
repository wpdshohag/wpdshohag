<?php

namespace App\Models;

class Instalment extends TenantModel
{
    public const UPDATED_AT = null;

    protected function casts(): array
    {
        return ['amount' => 'decimal:2', 'due_on' => 'date:Y-m-d'];
    }
}
