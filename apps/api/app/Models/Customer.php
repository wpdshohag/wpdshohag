<?php

namespace App\Models;

use Illuminate\Database\Eloquent\SoftDeletes;

class Customer extends TenantModel
{
    use SoftDeletes;

    protected function casts(): array
    {
        return ['credit_limit' => 'decimal:2', 'due_date' => 'date:Y-m-d', 'last_reminded_at' => 'datetime'];
    }
}
