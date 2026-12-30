<?php

namespace App\Http\Controllers\Api;

use App\Enums\Permission;
use App\Enums\Role;
use App\Exceptions\DomainRuleException;
use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Membership;
use App\Models\User;
use App\Services\Audit;
use App\Services\Billing\Entitlements;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

/** People who work in the shop, what each may do, and what they did. Only the owner reaches this. */
class EmployeeController extends Controller
{
    public function __construct(private TenantContext $context, private Audit $audit, private Entitlements $plan) {}

    public function index()
    {
        $members = Membership::with(['user', 'branch:id,name'])->where('tenant_id', $this->context->tenant()->id)->get()
            ->sortBy(fn (Membership $m) => [! $m->is_active, $m->role !== Role::Owner, $m->user->name]);

        return response()->json([
            'data' => $members->map($this->present(...))->values(),
            'meta' => ['roles' => collect(Role::cases())->reject(fn (Role $r) => $r === Role::Owner)
                ->mapWithKeys(fn (Role $r) => [$r->value => array_column($r->permissions(), 'value')])],
        ]);
    }

    public function store(Request $request)
    {
        $this->normalizePhone($request);
        $data = $request->validate($this->rules('required') + [
            'name' => ['required', 'string', 'max:120'],
            'phone' => ['required', self::phoneRule()],
            'password' => ['required', Password::min(8)],
        ]);
        $tenant = $this->context->tenant()->id;

        $member = DB::transaction(function () use ($data, $tenant) {
            $user = User::where('phone', $data['phone'])->first();
            // Another person's account is only invited. Its name and password are left alone.
            $isNew = ! $user;
            $user ??= User::create([
                'name' => $data['name'], 'phone' => $data['phone'], 'password' => $data['password'],
                'managed_by' => $tenant, 'must_change_password' => true,
            ]);
            $member = Membership::where('tenant_id', $tenant)->where('user_id', $user->id)->first() ?? new Membership(['tenant_id' => $tenant, 'user_id' => $user->id]);
            if ($member->exists && $member->is_active) {
                throw new DomainRuleException('employee_exists', 'This number is already in the shop.', 409);
            }
            $this->plan->assertRoomForStaff();
            $member->fill(['role' => $data['role'], 'permissions' => $data['permissions'] ?? null, 'branch_id' => $data['branch_id'] ?? null, 'is_active' => true, 'is_invited' => ! $isNew && $user->managed_by !== $tenant])->save();
            $this->audit->record('employee.added', $member, ['name' => $data['name'], 'role' => $data['role']]);

            return $member;
        });

        return $this->data($this->present($member->load('user')), 201);
    }

    public function update(Request $request, string $employee)
    {
        $member = $this->find($employee);
        $data = $request->validate($this->rules('sometimes') + ['is_active' => ['sometimes', 'boolean']]);
        if (($data['is_active'] ?? false) && ! $member->is_active) {
            $this->plan->assertRoomForStaff();
        }
        $member->fill($data);
        $changes = array_keys($member->getDirty());
        $member->save();
        $member->unsetRelation('branch');
        if ($changes) {
            $this->audit->record('employee.updated', $member, ['name' => $member->user->name, 'role' => $member->role->value, 'is_active' => $member->is_active, 'changed' => $changes]);
        }

        return $this->data($this->present($member));
    }

    public function resetPassword(Request $request, string $employee)
    {
        $member = $this->find($employee);
        $data = $request->validate(['password' => ['required', Password::min(8)]]);
        // Only for accounts this shop made. A person's own account is theirs to recover.
        if ($member->user->managed_by !== $this->context->tenant()->id) {
            throw new DomainRuleException('not_managed', 'This person looks after their own password.', 403);
        }
        $member->user->forceFill(['password' => $data['password'], 'must_change_password' => true, 'remember_token' => null, 'google_id' => null, 'google_email' => null])->save();
        $member->user->signOutEverywhere();
        $this->audit->record('employee.password_reset', $member, ['name' => $member->user->name]);

        return $this->data($this->present($member));
    }

    public function activity()
    {
        $page = AuditLog::with('user:id,name')->latest('created_at')->orderByDesc('id')->paginate(40);

        return $this->page($page, fn (AuditLog $log) => $log->only('id', 'action', 'data', 'created_at') + ['user' => $log->user?->name]);
    }

    private function find(string $id): Membership
    {
        $member = Membership::with('user')->where('tenant_id', $this->context->tenant()->id)->whereKey($id)->first();
        abort_if(! $member, 404);
        if ($member->role === Role::Owner) {
            throw new DomainRuleException('forbidden', 'The owner cannot be changed here.', 403);
        }

        return $member;
    }

    private function rules(string $presence): array
    {
        return [
            'role' => [$presence, Rule::enum(Role::class)->except([Role::Owner])],
            'permissions' => ['nullable', 'array', 'max:40'],
            // Left empty, the member works in every branch.
            'branch_id' => ['nullable', 'uuid', Rule::exists('branches', 'id')->where('tenant_id', $this->context->tenant()->id)->where('is_active', true)],
            'permissions.*' => ['string', 'distinct', Rule::enum(Permission::class)->except([Permission::ManageShop])],
        ];
    }

    private function present(Membership $member): array
    {
        return [
            'id' => $member->id, 'name' => $member->user->name, 'phone' => $member->user->phone, 'role' => $member->role->value,
            'permissions' => array_column($member->allowed(), 'value'), 'is_custom' => $member->permissions !== null,
            'branch' => $member->branch?->only('id', 'name'),
            'is_active' => $member->is_active, 'is_invited' => $member->is_invited,
            'can_reset_password' => $member->user->managed_by === $member->tenant_id,
        ];
    }
}
