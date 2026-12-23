<?php

namespace App\Models;

class Subscription extends PlatformModel
{
    protected $primaryKey = 'tenant_id';

    public function uniqueIds(): array
    {
        return [];
    }

    protected function casts(): array
    {
        return ['monthly_price' => 'decimal:2', 'trial_ends_at' => 'datetime', 'paid_until' => 'datetime'];
    }
}
