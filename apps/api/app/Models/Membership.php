<?php

namespace App\Models;

use App\Enums\Role;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Read before a shop is selected, so it is guarded by row security instead of the tenant scope. */
class Membership extends Model
{
    use HasUuids;

    protected $table = 'tenant_user_memberships';

    protected $fillable = ['tenant_id', 'user_id', 'role', 'is_active'];

    protected function casts(): array
    {
        return ['role' => Role::class, 'is_active' => 'boolean'];
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }
}
