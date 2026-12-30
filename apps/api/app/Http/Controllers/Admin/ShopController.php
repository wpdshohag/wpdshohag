<?php

namespace App\Http\Controllers\Admin;

use App\Exceptions\DomainRuleException;
use App\Http\Controllers\Controller;
use App\Models\Plan;
use App\Models\PlatformEvent;
use App\Models\SubscriptionInvoice;
use App\Models\SupportTicket;
use App\Models\Tenant;
use App\Services\Billing\BillingService;
use App\Services\Billing\Entitlements;
use App\Services\PlatformFigures;
use App\Services\PlatformLog;
use App\Services\ShopEraser;
use App\Support\Phone;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;

/** Shops as customers of the platform. Their sales, stock and khata are out of reach here on purpose. */
class ShopController extends Controller
{
    public function __construct(private Entitlements $plan, private PlatformLog $log, private PlatformFigures $figures) {}

    public function index(Request $request)
    {
        $filters = $request->validate(['search' => ['nullable', 'string', 'max:100'], 'filter' => ['nullable', 'in:care,trial,paid,ended,blocked']]);
        $now = now();
        $filter = $filters['filter'] ?? null;
        $shops = $filter === 'care' ? $this->figures->needCare() : Tenant::query()->open()->select('tenants.*');
        $page = $shops->with(['owner:id,name,phone', 'firstBooks:id,created_at'])->leftJoin('subscriptions as s', 's.tenant_id', '=', 'tenants.id')
            ->when($filters['search'] ?? null, function ($q, $search) {
                $like = '%'.addcslashes($search, '%_\\').'%';
                $digits = Phone::latinDigits($like);
                $q->where(fn ($q) => $q->where('tenants.name', 'ilike', $like)->orWhere('tenants.phone', 'like', $digits)
                    ->orWhereHas('owner', fn ($q) => $q->where('name', 'ilike', $like)->orWhere('phone', 'like', $digits)));
            })
            ->when($filter, fn ($q, $filter) => match ($filter) {
                'care' => $q,
                'paid' => $q->where('s.paid_until', '>', $now),
                'trial' => $q->where('s.trial_ends_at', '>', $now)->where(fn ($q) => $q->whereNull('s.paid_until')->orWhere('s.paid_until', '<=', $now)),
                'ended' => $q->where(fn ($q) => $q->whereNull('s.paid_until')->orWhere('s.paid_until', '<=', $now))->where(fn ($q) => $q->whereNull('s.trial_ends_at')->orWhere('s.trial_ends_at', '<=', $now)),
                'blocked' => $q->whereNotNull('tenants.blocked_at'),
            })
            // A shop that opened new books is not a new shop.
            ->orderByRaw('coalesce((SELECT f.created_at FROM tenants f WHERE f.id = tenants.first_id), tenants.created_at) DESC')->orderBy('tenants.id')->paginate(30);

        return $this->page($page, $this->present(...));
    }

    public function show(string $shop)
    {
        $tenant = Tenant::with(['owner:id,name,phone', 'firstBooks:id,created_at'])->kept()->findOrFail($shop);

        return $this->data($this->present($tenant) + [
            'address' => $tenant->address, 'phone' => $tenant->phone, 'blocked_reason' => $tenant->blocked_reason,
            'days_used' => $this->figures->daysUsed($tenant), 'counted_since' => $this->figures->countedSince(),
            'plans' => Plan::where('id', '<>', Plan::FREE)->orderBy('position')->get(['id', 'name_bn', 'name_en'])->map->only('id', 'name_bn', 'name_en'),
            'invoices' => SubscriptionInvoice::where('tenant_id', $shop)->latest()->limit(24)->get()->map->only('id', 'number', 'plan_id', 'months', 'amount', 'status', 'paid_at', 'period_until', 'created_at'),
            'tickets' => SupportTicket::where('tenant_id', $shop)->latest('last_message_at')->limit(10)->get()->map->only('id', 'subject', 'status', 'last_message_at'),
            'events' => PlatformEvent::with('admin:id,name')->whereIn('tenant_id', $tenant->allBooks())->latest('created_at')->limit(20)->get()->map(fn (PlatformEvent $e) => $e->only('id', 'action', 'data', 'created_at') + ['admin' => $e->admin?->name]),
        ]);
    }

    public function grant(Request $request, string $shop, BillingService $billing)
    {
        Tenant::query()->kept()->findOrFail($shop);
        $data = $request->validate([
            'plan' => ['required', 'string', Rule::exists('plans', 'id')->whereNot('id', Plan::FREE)],
            'days' => ['required', 'integer', 'min:1', 'max:365'],
            'reason' => ['required', 'string', 'max:255'],
        ]);
        $billing->grant($shop, Plan::findOrFail($data['plan']), (int) $data['days']);
        $this->log->record('shop.days_given', $shop, $data);

        return $this->show($shop);
    }

    public function block(Request $request, string $shop)
    {
        $data = $request->validate(['reason' => ['required', 'string', 'max:255']]);
        Tenant::query()->kept()->findOrFail($shop)->forceFill(['blocked_at' => now(), 'blocked_reason' => $data['reason']])->save();
        $this->log->record('shop.blocked', $shop, $data);

        return $this->show($shop);
    }

    public function unblock(string $shop)
    {
        Tenant::query()->kept()->findOrFail($shop)->forceFill(['blocked_at' => null, 'blocked_reason' => null])->save();
        $this->log->record('shop.unblocked', $shop);

        return $this->show($shop);
    }

    /**
     * One change for several shops. A shop that cannot take it is left as it was and named in the answer, and the
     * others go on. Erasing is not here on purpose: that is done one shop at a time.
     */
    public function bulk(Request $request, BillingService $billing)
    {
        $data = $request->validate([
            'client_id' => ['required', 'uuid'],
            'shops' => ['required', 'array', 'min:1', 'max:100'], 'shops.*' => ['uuid', 'distinct'],
            'action' => ['required', 'in:days,block,unblock'],
            // Without a plan, each shop gets the days on the plan it has now.
            'plan' => ['nullable', 'string', Rule::exists('plans', 'id')->whereNot('id', Plan::FREE)],
            'days' => ['required_if:action,days', 'integer', 'min:1', 'max:365'],
            'reason' => ['required_unless:action,unblock', 'nullable', 'string', 'max:255'],
        ]);
        // Sent twice after a lost answer, the days must not be given twice.
        $key = "admin-bulk:{$request->user('platform')->id}:{$data['client_id']}";
        $answer = Cache::lock("{$key}:lock", 120)->block(60, function () use ($key, $data, $billing) {
            if ($earlier = Cache::get($key)) {
                return $earlier;
            }
            $answer = DB::transaction(fn () => $this->applyToAll($data, $billing));
            Cache::put($key, $answer, now()->addDay());

            return $answer;
        });

        return $this->data($answer);
    }

    /** @return array{done: int, skipped: list<array{id: string, name: string, code: string}>} */
    private function applyToAll(array $data, BillingService $billing): array
    {
        $done = 0;
        $skipped = [];
        $shops = Tenant::query()->open()->whereKey($data['shops'])->orderBy('id')->lockForUpdate()->get()->keyBy('id');
        foreach ($data['shops'] as $id) {
            $shop = $shops->get($id);
            try {
                if (! $shop) {
                    throw new DomainRuleException('not_found', 'This shop is not here any more.', 404);
                }
                match ($data['action']) {
                    'days' => $this->giveDays($shop, $data, $billing),
                    'block' => $this->setBlocked($shop, $data['reason']),
                    'unblock' => $this->setBlocked($shop, null),
                };
                $done++;
            } catch (DomainRuleException $problem) {
                $skipped[] = ['id' => $id, 'name' => $shop->name ?? '', 'code' => $problem->errorCode];
            }
        }

        return compact('done', 'skipped');
    }

    private function giveDays(Tenant $shop, array $data, BillingService $billing): void
    {
        $plan = isset($data['plan']) ? Plan::findOrFail($data['plan']) : $this->plan->of($shop->id)['plan'];
        if ($plan->id === Plan::FREE) {
            throw new DomainRuleException('no_plan_running', 'The shop has no plan now. Choose one.', 409);
        }
        $billing->grant($shop->id, $plan, (int) $data['days']);
        $this->log->record('shop.days_given', $shop->id, ['plan' => $plan->id, 'days' => (int) $data['days'], 'reason' => $data['reason']]);
    }

    private function setBlocked(Tenant $shop, ?string $reason): void
    {
        if (($shop->blocked_at !== null) === ($reason !== null)) {
            throw new DomainRuleException($reason === null ? 'already_open' : 'already_blocked', 'Nothing to change.', 409);
        }
        $shop->forceFill(['blocked_at' => $reason === null ? null : now(), 'blocked_reason' => $reason])->save();
        $this->log->record($reason === null ? 'shop.unblocked' : 'shop.blocked', $shop->id, $reason === null ? [] : ['reason' => $reason]);
    }

    /** For good. The name and the staff member's own password are asked again, and the log keeps who did it and why. */
    public function erase(Request $request, string $shop, ShopEraser $eraser)
    {
        $data = $request->validate(['name' => ['required', 'string', 'max:255'], 'reason' => ['required', 'string', 'max:255'], 'password' => ['required', 'string', 'max:200']]);
        if (! Hash::check($data['password'], $request->user('platform')->password)) {
            throw new DomainRuleException('password_wrong', 'The current password is wrong.');
        }
        DB::transaction(function () use ($shop, $data, $eraser) {
            $erased = $eraser->erase($shop, $data['name']);
            $this->log->record('shop.erased', $shop, $erased + ['reason' => $data['reason']]);
        });

        return response()->noContent();
    }

    private function present(Tenant $tenant): array
    {
        $plan = $this->plan->of($tenant->id);

        return $tenant->only('id', 'name', 'business_type') + [
            'created_at' => $tenant->firstBooks->created_at ?? $tenant->created_at,
            'last_used_on' => $tenant->last_used_on?->toDateString(), 'is_blocked' => $tenant->blocked_at !== null,
            'owner' => $tenant->owner?->only('name', 'phone'),
            'plan' => $plan['plan']->only('id', 'name_bn', 'name_en') + ['status' => $plan['status'], 'ends_at' => $plan['ends_at']],
            // Only in the list of shops that need a talk.
            'care' => $tenant->hasAttribute('care') ? ['reason' => $tenant->care, 'date' => $tenant->care_date] : null,
        ];
    }
}
