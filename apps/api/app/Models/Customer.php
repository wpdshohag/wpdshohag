<?php

namespace App\Models;

use Illuminate\Database\Eloquent\SoftDeletes;

class Customer extends TenantModel
{
    use SoftDeletes;

    protected function casts(): array
    {
        return ['credit_limit' => 'decimal:2'];
    }
}
