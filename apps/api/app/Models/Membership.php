<?php

namespace App\Models;

use App\Enums\Permission;
use App\Enums\Role;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Read before a shop is selected, so it is guarded by row security instead of the tenant scope. */
class Membership extends Model
{
    use HasUuids;

    protected $table = 'tenant_user_memberships';

    protected $fillable = ['tenant_id', 'user_id', 'role', 'is_active', 'is_invited', 'permissions', 'branch_id'];

    protected $attributes = ['is_active' => true, 'is_invited' => false, 'permissions' => null, 'branch_id' => null];

    protected function casts(): array
    {
        return ['role' => Role::class, 'is_active' => 'boolean', 'is_invited' => 'boolean', 'permissions' => 'array'];
    }

    /** @return list<Permission> */
    public function allowed(): array
    {
        if ($this->permissions === null || $this->role === Role::Owner) {
            return $this->role->permissions();
        }

        return array_values(array_filter(array_map(Permission::tryFrom(...), $this->permissions), fn (?Permission $p) => $p && $p !== Permission::ManageShop));
    }

    /** Memberships that let a user into a shop now. */
    public function scopeUsable(Builder $query): void
    {
        $query->where('is_active', true)->where('is_invited', false);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }
}
