<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Tenant extends Model
{
    use HasUuids;

    protected $fillable = ['name', 'business_type', 'phone', 'address', 'allow_negative_stock', 'cashier_discount_limit', 'owner_id', 'auto_reminders', 'vat_rate', 'vat_number', 'vat_signer_name', 'vat_signer_title', 'assistant_enabled'];

    protected $attributes = [
        'currency' => 'BDT', 'timezone' => 'Asia/Dhaka', 'allow_negative_stock' => false, 'cashier_discount_limit' => '5.00',
        'blocked_at' => null, 'blocked_reason' => null, 'last_used_on' => null, 'auto_reminders' => false, 'vat_rate' => null, 'vat_number' => null, 'vat_signer_name' => null, 'vat_signer_title' => null, 'assistant_enabled' => false,
    ];

    public function owner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'owner_id');
    }

    protected function casts(): array
    {
        return ['allow_negative_stock' => 'boolean', 'cashier_discount_limit' => 'decimal:2', 'auto_reminders' => 'boolean', 'assistant_enabled' => 'boolean', 'vat_rate' => 'decimal:2', 'blocked_at' => 'datetime', 'last_used_on' => 'date:Y-m-d'];
    }
}
