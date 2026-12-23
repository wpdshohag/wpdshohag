<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\DomainRuleException;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\Inventory;
use App\Models\Membership;
use App\Services\Audit;
use App\Services\Billing\Entitlements;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** The places a shop sells from. Everyone sees the names. Only the owner changes them. */
class BranchController extends Controller
{
    public function __construct(private TenantContext $context, private Audit $audit) {}

    public function index()
    {
        return $this->data(Branch::orderByDesc('is_main')->orderBy('name')->get()->map($this->present(...)));
    }

    public function store(Request $request, Entitlements $plan)
    {
        $this->normalizePhone($request);
        $data = $request->validate($this->rules('required'));
        $branch = DB::transaction(function () use ($data, $plan) {
            // One at a time, so two requests cannot both take the last place in the plan.
            DB::select('SELECT pg_advisory_xact_lock(hashtext(?))', ['branches'.$this->context->tenant()->id]);
            $plan->assertRoomForBranch();
            $this->assertNameFree($data['name']);

            return Branch::create($data + ['is_main' => false, 'is_active' => true]);
        });
        $this->audit->record('branch.added', $branch, ['name' => $branch->name]);

        return $this->data($this->present($branch), 201);
    }

    public function update(Request $request, Branch $branch, Entitlements $plan)
    {
        $this->normalizePhone($request);
        $data = $request->validate($this->rules('sometimes') + ['is_active' => ['sometimes', 'boolean']]);
        DB::transaction(function () use ($data, $branch, $plan) {
            DB::select('SELECT pg_advisory_xact_lock(hashtext(?))', ['branches'.$this->context->tenant()->id]);
            if (isset($data['name'])) {
                $this->assertNameFree($data['name'], $branch->id);
            }
            if (($data['is_active'] ?? null) === true && ! $branch->is_active) {
                $plan->assertRoomForBranch();
            }
            if (($data['is_active'] ?? null) === false && $branch->is_active) {
                $this->assertEmpty($branch);
            }
            $branch->fill($data);
            $changes = $branch->getDirty();
            $branch->save();
            if ($changes) {
                $this->audit->record('branch.updated', $branch, ['name' => $branch->name] + $changes);
            }
        });

        return $this->data($this->present($branch));
    }

    /** Goods and cash may not disappear from sight with a closed branch. */
    private function assertEmpty(Branch $branch): void
    {
        if ($branch->is_main) {
            throw new DomainRuleException('main_branch', 'The main branch cannot be closed.', 409);
        }
        $cash = DB::table('ledger_entries as l')->join('journal_entries as j', 'j.id', '=', 'l.journal_entry_id')
            ->where('l.tenant_id', $this->context->tenant()->id)->where('j.branch_id', $branch->id)->where('l.account', 'cash')
            ->selectRaw('coalesce(sum(l.debit - l.credit), 0) <> 0 AS has_cash')->value('has_cash');
        if ($cash || Inventory::where('branch_id', $branch->id)->where('quantity', '<>', 0)->exists()) {
            throw new DomainRuleException('branch_not_empty', 'Send its goods and cash to another branch first.', 409);
        }
        if (Membership::where('tenant_id', $this->context->tenant()->id)->where('branch_id', $branch->id)->where('is_active', true)->exists()) {
            throw new DomainRuleException('branch_has_staff', 'Someone works only in this branch. Move them first.', 409);
        }
    }

    private function assertNameFree(string $name, ?string $exceptId = null): void
    {
        if (Branch::whereRaw('lower(name) = ?', [mb_strtolower(trim($name))])->when($exceptId, fn ($q) => $q->whereKeyNot($exceptId))->exists()) {
            throw new DomainRuleException('branch_exists', 'A branch with this name is already there.', 409);
        }
    }

    private function rules(string $presence): array
    {
        return [
            'name' => [$presence, 'string', 'max:80'],
            'phone' => ['nullable', self::phoneRule()],
            'address' => ['nullable', 'string', 'max:255'],
        ];
    }

    private function present(Branch $branch): array
    {
        return $branch->only('id', 'name', 'phone', 'address', 'is_main', 'is_active');
    }
}
