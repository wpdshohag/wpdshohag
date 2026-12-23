<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Base for records between a shop and the platform. Row security shows a shop its own rows only.
 * All of them open inside TenantContext::asPlatform(). Shop code must still name its shop in every query.
 */
abstract class PlatformModel extends Model
{
    use HasUuids;

    protected $guarded = [];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }
}
