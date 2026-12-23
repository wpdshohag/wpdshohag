<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Plan extends Model
{
    public const FREE = 'free';

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = ['name_bn', 'name_en', 'monthly_price', 'max_products', 'max_staff', 'monthly_sms', 'max_branches', 'monthly_questions'];

    protected function casts(): array
    {
        return ['monthly_price' => 'decimal:2', 'features' => 'array'];
    }
}
