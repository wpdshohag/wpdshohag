<?php

namespace App\Http\Controllers\Api;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\Customer;
use App\Models\Membership;
use App\Models\ProductVariant;
use App\Models\Sale;
use App\Models\Subscription;
use App\Models\Tenant;
use App\Services\Audit;
use App\Services\Billing\Entitlements;
use App\Services\MoneyService;
use App\Services\Sms\SmsService;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class ShopController extends Controller
{
    private const TYPES = ['grocery', 'clothing', 'cosmetics', 'electronics', 'wholesale', 'other'];

    public function __construct(private TenantContext $context, private Entitlements $plan, private SmsService $sms) {}

    public function store(Request $request, MoneyService $money, Audit $audit)
    {
        $this->normalizePhone($request);
        $data = $request->validate($this->rules('required') + ['opening_cash' => ['nullable', ...self::MONEY]]);

        $tenant = DB::transaction(function () use ($request, $data, $money, $audit) {
            $tenant = Tenant::create(collect($data)->except('opening_cash')->all() + ['owner_id' => $request->user()->id]);
            $this->context->enter($tenant, Role::Owner);
            // One trial per person, not one per shop.
            $first = Tenant::where('owner_id', $request->user()->id)->count() === 1;
            Subscription::create(['tenant_id' => $tenant->id, 'trial_ends_at' => $first ? now()->addDays(config('dokanos.billing.trial_days')) : null]);
            Branch::create(['name' => 'মূল দোকান', 'is_main' => true]);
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
        $plan = $this->plan->current();

        return $this->data($tenant->only('id', 'name', 'business_type', 'phone', 'address', 'currency', 'timezone', 'allow_negative_stock', 'cashier_discount_limit', 'auto_reminders', 'assistant_enabled', 'vat_rate', 'vat_number', 'vat_signer_name', 'vat_signer_title') + [
            'plan' => $plan['plan']->only('id', 'name_bn', 'name_en', 'features') + ['status' => $plan['status'], 'ends_at' => $plan['ends_at']],
            // What a receipt of the open branch says, for receipts written without internet.
            'letterhead' => $this->letterhead($this->context->branch()),
            'sms' => $this->sms->isConnected(),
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
            'auto_reminders' => ['sometimes', 'boolean'],
            'assistant_enabled' => ['sometimes', 'boolean'],
            'vat_rate' => ['sometimes', 'nullable', ...self::VAT_RATE],
            'vat_number' => ['sometimes', 'nullable', 'string', 'max:20'],
            'vat_signer_name' => ['sometimes', 'nullable', 'string', 'max:120'],
            'vat_signer_title' => ['sometimes', 'nullable', 'string', 'max:80'],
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
