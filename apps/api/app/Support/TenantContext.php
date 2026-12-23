<?php

namespace App\Support;

use App\Enums\Permission;
use App\Enums\Role;
use App\Exceptions\DomainRuleException;
use App\Models\Branch;
use App\Models\Tenant;
use Illuminate\Support\Facades\DB;
use LogicException;

/** The verified shop, branch and role for the current request. Never filled from unchecked input. */
final class TenantContext
{
    private ?Tenant $tenant = null;

    private ?Branch $branch = null;

    private ?Role $role = null;

    /** @var list<Permission> */
    private array $permissions = [];

    /** @param list<Permission>|null $permissions the member's own list, or null for what the role normally has */
    public function enter(Tenant $tenant, Role $role, ?array $permissions = null): void
    {
        $this->permissions = $permissions ?? $role->permissions();
        $this->tenant = $tenant;
        $this->role = $role;
        $this->branch = null;
        self::setting('app.tenant_id', $tenant->id);
    }

    public function leave(): void
    {
        $this->tenant = $this->branch = $this->role = null;
        $this->permissions = [];
        self::setting('app.tenant_id', '');
        self::setting('app.user_id', '');
    }

    public static function identify(string $userId): void
    {
        self::setting('app.user_id', $userId);
    }

    public function active(): bool
    {
        return $this->tenant !== null;
    }

    public function tenant(): Tenant
    {
        return $this->tenant ?? throw new LogicException('No shop is selected.');
    }

    public function branch(): Branch
    {
        return $this->branch ??= Branch::query()->where('is_main', true)->firstOrFail();
    }

    public function role(): Role
    {
        return $this->role ?? throw new LogicException('No shop is selected.');
    }

    public function can(Permission $permission): bool
    {
        return in_array($permission, $this->permissions, true);
    }

    public function authorize(Permission $permission): void
    {
        if (! $this->can($permission)) {
            throw new DomainRuleException('forbidden', 'Your role does not allow this action.', 403);
        }
    }

    private static function setting(string $name, string $value): void
    {
        DB::select('SELECT set_config(?, ?, false)', [$name, $value]);
    }
}
