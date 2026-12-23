<?php

namespace App\Http\Controllers\Api;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\Customer;
use App\Models\Membership;
use App\Models\ProductVariant;
use App\Models\Sale;
use App\Models\Tenant;
use App\Services\Audit;
use App\Services\MoneyService;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class ShopController extends Controller
{
    private const TYPES = ['grocery', 'clothing', 'cosmetics', 'electronics', 'wholesale', 'other'];

    public function __construct(private TenantContext $context) {}

    public function store(Request $request, MoneyService $money, Audit $audit)
    {
        $this->normalizePhone($request);
        $data = $request->validate($this->rules('required') + ['opening_cash' => ['nullable', ...self::MONEY]]);

        $tenant = DB::transaction(function () use ($request, $data, $money, $audit) {
            $tenant = Tenant::create(collect($data)->except('opening_cash')->all());
            $this->context->enter($tenant, Role::Owner);
            Branch::create(['name' => 'Main', 'is_main' => true]);
            Membership::create(['tenant_id' => $tenant->id, 'user_id' => $request->user()->id, 'role' => Role::Owner, 'is_active' => true]);
            $money->openingCash($data['opening_cash'] ?? '0');
            $audit->record('shop.created', $tenant);

            return $tenant;
        });
        $this->context->leave();
        // An employee who opens their own shop is no longer an account that another shop looks after.
        $request->user()->forceFill(['managed_by' => null])->save();

        return $this->data(['id' => $tenant->id, 'name' => $tenant->name], 201);
    }

    public function show()
    {
        $tenant = $this->context->tenant();

        return $this->data($tenant->only('id', 'name', 'business_type', 'phone', 'address', 'currency', 'timezone', 'allow_negative_stock', 'cashier_discount_limit') + [
            // Each step is done only when the real record exists.
            'setup' => [
                'product' => ProductVariant::query()->exists(),
                'customer' => Customer::query()->exists(),
                'sale' => Sale::query()->exists(),
            ],
        ]);
    }

    public function update(Request $request, Audit $audit)
    {
        $this->normalizePhone($request);
        $data = $request->validate($this->rules('sometimes') + [
            'allow_negative_stock' => ['sometimes', 'boolean'],
            'cashier_discount_limit' => ['sometimes', 'numeric', 'min:0', 'max:100', 'regex:/^\d+(\.\d{1,2})?$/'],
        ]);
        $tenant = $this->context->tenant();
        $tenant->fill($data);
        $changes = $tenant->getDirty();
        $tenant->save();
        if ($changes) {
            $audit->record('shop.updated', $tenant, $changes);
        }

        return $this->show();
    }

    private function rules(string $presence): array
    {
        return [
            'name' => [$presence, 'string', 'max:120'],
            'business_type' => [$presence, Rule::in(self::TYPES)],
            'phone' => ['nullable', self::phoneRule()],
            'address' => ['nullable', 'string', 'max:255'],
        ];
    }
}
