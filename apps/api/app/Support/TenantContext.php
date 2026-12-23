<?php

namespace App\Support;

use App\Enums\Permission;
use App\Enums\Role;
use App\Exceptions\DomainRuleException;
use App\Models\Branch;
use App\Models\Tenant;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use LogicException;

/** The verified shop, branch and role for the current request. Never filled from unchecked input. */
final class TenantContext
{
    private ?Tenant $tenant = null;

    private ?Branch $branch = null;

    private ?Role $role = null;

    private ?bool $severalBranches = null;

    private bool $everyBranch = true;

    /** @var list<Permission> */
    private array $permissions = [];

    /**
     * @param  list<Permission>|null  $permissions  the member's own list, or null for what the role normally has
     * @param  ?string  $onlyBranch  the one branch this member works in, or null for every branch
     */
    public function enter(Tenant $tenant, Role $role, ?array $permissions = null, ?string $onlyBranch = null): void
    {
        $this->permissions = $permissions ?? $role->permissions();
        $this->tenant = $tenant;
        $this->role = $role;
        $this->branch = null;
        $this->severalBranches = null;
        $this->everyBranch = $onlyBranch === null;
        self::setting('app.tenant_id', $tenant->id);
        if ($onlyBranch) {
            $this->branch = Branch::findOrFail($onlyBranch);
        }
    }

    public function leave(): void
    {
        $this->tenant = $this->branch = $this->role = null;
        $this->permissions = [];
        $this->severalBranches = null;
        $this->everyBranch = true;
        self::setting('app.tenant_id', '');
        self::setting('app.user_id', '');
        self::setting('app.platform', '');
    }

    /**
     * Opens the billing, support and SMS records of every shop for the length of the callback.
     * A shop's sales, stock and khata stay closed, because their row security has no such exception.
     *
     * @template T
     *
     * @param  callable(): T  $work
     * @return T
     */
    public static function asPlatform(callable $work): mixed
    {
        $before = DB::selectOne("SELECT current_setting('app.platform', true) AS value")->value ?? '';
        self::setting('app.platform', 'on');
        try {
            return $work();
        } finally {
            // After a failed statement the transaction accepts no more commands. Its rollback restores nothing here,
            // so the setting is cleared again when the request ends.
            rescue(fn () => self::setting('app.platform', $before), report: false);
        }
    }

    /**
     * Opens the records of other books for plain queries, such as the closed books of the same shop. The caller has
     * already checked that they belong together. Models still look at the selected shop.
     *
     * @template T
     *
     * @param  callable(): T  $work
     * @return T
     */
    public static function within(string $tenantId, callable $work): mixed
    {
        $before = DB::selectOne("SELECT current_setting('app.tenant_id', true) AS value")->value ?? '';
        self::setting('app.tenant_id', $tenantId);
        try {
            return $work();
        } finally {
            rescue(fn () => self::setting('app.tenant_id', $before), report: false);
        }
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

    /** Opens another branch, when the member may work there. */
    public function useBranch(string $id): void
    {
        $branch = $this->branch?->id === $id ? $this->branch : ($this->everyBranch && Str::isUuid($id) ? Branch::find($id) : null);
        if (! $branch) {
            throw new DomainRuleException('branch_not_available', 'This branch is not available to you.', 403);
        }
        $this->branch = $branch;
    }

    /** True for a member who may open every branch and see them together. */
    public function everyBranch(): bool
    {
        return $this->everyBranch;
    }

    public function severalBranches(): bool
    {
        return $this->severalBranches ??= Branch::count() > 1;
    }

    /** Goods and cash of a record belong to its own branch. Changing it needs that branch open. */
    public function assertHere(string $branchId): void
    {
        if ($branchId !== $this->branch()->id) {
            throw new DomainRuleException('other_branch', 'This belongs to another branch. Open that branch first.', 409, ['branch' => Branch::find($branchId)->name ?? '']);
        }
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
