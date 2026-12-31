<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Tenant extends Model
{
    use HasUuids;

    protected $fillable = ['name', 'business_type', 'phone', 'address', 'allow_negative_stock', 'cashier_discount_limit', 'owner_id', 'auto_reminders', 'vat_rate', 'vat_number', 'vat_signer_name', 'vat_signer_title', 'assistant_enabled'];

    protected $attributes = [
        'currency' => 'BDT', 'timezone' => 'Asia/Dhaka', 'allow_negative_stock' => false, 'cashier_discount_limit' => '5.00',
        'blocked_at' => null, 'blocked_reason' => null, 'last_used_on' => null, 'auto_reminders' => false, 'vat_rate' => null, 'vat_number' => null, 'vat_signer_name' => null, 'vat_signer_title' => null, 'assistant_enabled' => false, 'first_id' => null, 'archived_at' => null, 'erased_at' => null, 'logo_id' => null,
    ];

    /** The books in use. A shop that started again also has closed ones. */
    public function scopeOpen(Builder $query): void
    {
        $query->whereNull($query->qualifyColumn('archived_at'));
    }

    /** Shops the platform has not erased. */
    public function scopeKept(Builder $query): void
    {
        $query->whereNull($query->qualifyColumn('erased_at'));
    }

    /** All books of the same shop, open and closed. */
    public function scopeSameShop(Builder $query, self $tenant): void
    {
        $first = $tenant->first_id ?? $tenant->id;
        $query->where(fn (Builder $q) => $q->where('id', $first)->orWhere('first_id', $first));
    }

    /** @return list<string> */
    public function allBooks(): array
    {
        return self::query()->sameShop($this)->orderBy('id')->pluck('id')->all();
    }

    /** The books this shop began with, or null while it still uses those. */
    public function firstBooks(): BelongsTo
    {
        return $this->belongsTo(self::class, 'first_id');
    }

    public function owner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'owner_id');
    }

    protected function casts(): array
    {
        return ['allow_negative_stock' => 'boolean', 'cashier_discount_limit' => 'decimal:2', 'auto_reminders' => 'boolean', 'assistant_enabled' => 'boolean', 'vat_rate' => 'decimal:2', 'blocked_at' => 'datetime', 'archived_at' => 'datetime', 'erased_at' => 'datetime', 'last_used_on' => 'date:Y-m-d'];
    }
}
