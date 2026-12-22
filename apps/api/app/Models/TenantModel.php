<?php

namespace App\Models;

use App\Support\TenantContext;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/** Base for every shop-owned record: reads are filtered and writes are stamped with the verified shop. */
abstract class TenantModel extends Model
{
    use HasUuids;

    protected $guarded = ['tenant_id'];

    protected static function booted(): void
    {
        static::addGlobalScope('tenant', function (Builder $query) {
            $query->where($query->qualifyColumn('tenant_id'), app(TenantContext::class)->tenant()->id);
        });
        static::creating(function (self $model) {
            $model->setAttribute('tenant_id', app(TenantContext::class)->tenant()->id);
        });
    }
}
