<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class Tenant extends Model
{
    use HasUuids;

    protected $fillable = ['name', 'business_type', 'phone', 'address', 'allow_negative_stock', 'cashier_discount_limit'];

    protected $attributes = [
        'currency' => 'BDT', 'timezone' => 'Asia/Dhaka', 'allow_negative_stock' => false, 'cashier_discount_limit' => '5.00',
    ];

    protected function casts(): array
    {
        return ['allow_negative_stock' => 'boolean', 'cashier_discount_limit' => 'decimal:2'];
    }
}
