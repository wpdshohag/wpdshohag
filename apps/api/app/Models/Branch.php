<?php

namespace App\Models;

class Branch extends TenantModel
{
    protected function casts(): array
    {
        return ['is_main' => 'boolean', 'is_active' => 'boolean'];
    }
}
