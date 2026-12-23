<?php

namespace App\Services;

use App\Enums\Role;
use App\Exceptions\DomainRuleException;
use App\Models\Branch;
use App\Models\Membership;
use App\Models\Subscription;
use App\Models\SubscriptionInvoice;
use App\Models\SubscriptionPayment;
use App\Models\SupportTicket;
use App\Models\Tenant;
use App\Models\User;
use App\Support\TenantContext;
use Illuminate\Support\Facades\DB;

/**
 * Lets a shop start again without erasing anything. Its records live in "books", one tenant each. Starting again opens
 * new books and closes the old ones, which stay whole and can be opened again.
 *
 * What belongs to the shop itself goes along: its settings, branches, staff, plan, bills and support talks.
 */
final class ShopBooks
{
    public function __construct(private TenantContext $context, private Audit $audit) {}

    /** Opens empty books with the same settings, branches and staff. */
    public function startAgain(): Tenant
    {
        return DB::transaction(function () {
            $from = $this->lockOpen();
            // In the order they were made: the numbers of their VAT papers depend on it.
            $branches = Branch::orderBy('id')->get();
            $to = $this->create($from);
            foreach ($branches as $branch) {
                Branch::create($branch->only('name', 'is_main', 'phone', 'address', 'is_active'));
            }

            return $this->hand($from, $to, 'shop.reset');
        });
    }

    /**
     * Opens new books that $fill writes, such as the records of a backup.
     *
     * @param  array<string, mixed>  $settings
     * @param  callable(Tenant): void  $fill
     */
    public function startWith(array $settings, callable $fill): Tenant
    {
        return DB::transaction(function () use ($settings, $fill) {
            $from = $this->lockOpen();
            $to = $this->create($from, $settings);
            $fill($to);

            return $this->hand($from, $to, 'shop.restored');
        });
    }

    /** Goes back to books that were closed before. The ones in use now are closed in turn. */
    public function reopen(string $id): Tenant
    {
        return DB::transaction(function () use ($id) {
            $from = $this->lockOpen();
            $to = $this->closed()->lockForUpdate()->findOrFail($id);
            $this->context->enter($to, Role::Owner);

            return $this->hand($from, $to, 'shop.reopened');
        });
    }

    /** The closed books of the open shop, with enough about each to recognise it. */
    public function list(): array
    {
        return $this->closed()->orderByDesc('archived_at')->get()->map(fn (Tenant $books) => TenantContext::within($books->id, function () use ($books) {
            $of = fn (string $table) => DB::table($table)->where('tenant_id', $books->id);
            $sales = $of('sales')->selectRaw('count(*) AS count, min(occurred_at) AS first, max(occurred_at) AS last')->first();

            return $books->only('id', 'name', 'archived_at') + [
                'sales' => $sales->count, 'products' => $of('products')->whereNull('deleted_at')->count(), 'customers' => $of('customers')->whereNull('deleted_at')->count(),
                'first_sale_at' => $sales->first, 'last_sale_at' => $sales->last,
            ];
        }))->all();
    }

    public function closed()
    {
        return Tenant::query()->sameShop($this->context->tenant())->whereNotNull('archived_at');
    }

    /** One change of books at a time, so a second tap cannot start twice. */
    private function lockOpen(): Tenant
    {
        $first = $this->context->tenant()->first_id ?? $this->context->tenant()->id;
        Tenant::whereKey($first)->lockForUpdate()->firstOrFail();
        $tenant = Tenant::whereKey($this->context->tenant()->id)->lockForUpdate()->firstOrFail();
        if ($tenant->archived_at) {
            throw new DomainRuleException('shop_replaced', 'The shop has started new books.', 409);
        }

        return $tenant;
    }

    /** @param array<string, mixed> $settings */
    private function create(Tenant $from, array $settings = []): Tenant
    {
        $to = $from->replicate()->forceFill($settings + ['first_id' => $from->first_id ?? $from->id]);
        $to->save();
        $this->context->enter($to, Role::Owner);

        return $to;
    }

    private function hand(Tenant $from, Tenant $to, string $action): Tenant
    {
        $from->forceFill(['archived_at' => now()])->save();
        $to->forceFill(['archived_at' => null])->save();
        $this->copyStaff($from, $to);
        $this->carryVatNumbers($from, $to);
        $this->moveAccount($from, $to);
        $this->audit->record($action, $to, ['name' => $to->name]);

        return $to;
    }

    /** The people who work here now, with the access they have now. Someone who was let go stays out of reopened books too. */
    private function copyStaff(Tenant $from, Tenant $to): void
    {
        [$staff, $names] = TenantContext::within($from->id, fn () => [
            Membership::where('tenant_id', $from->id)->get(),
            DB::table('branches')->where('tenant_id', $from->id)->pluck('name', 'id'),
        ]);
        $branches = Branch::orderByDesc('is_main')->orderBy('id')->get();

        Membership::where('tenant_id', $to->id)->whereNotIn('user_id', $staff->pluck('user_id'))->update(['is_active' => false]);
        foreach ($staff as $person) {
            // A person tied to one branch stays tied to the one with the same name, or else to the main one.
            $branch = $person->branch_id ? ($branches->firstWhere('name', $names[$person->branch_id] ?? null) ?? $branches->first())->id : null;
            Membership::updateOrCreate(
                ['tenant_id' => $to->id, 'user_id' => $person->user_id],
                ['role' => $person->role, 'permissions' => $person->permissions, 'is_active' => $person->is_active, 'is_invited' => $person->is_invited, 'branch_id' => $branch],
            );
        }
        User::where('managed_by', $from->id)->update(['managed_by' => $to->id]);
    }

    /** The VAT office must never see the same invoice number twice, so those numbers go on where they were. */
    private function carryVatNumbers(Tenant $from, Tenant $to): void
    {
        if ($from->vat_number !== $to->vat_number) {
            return;
        }
        $numbers = TenantContext::within($from->id, fn () => DB::table('document_counters')->where('tenant_id', $from->id)->where('kind', 'like', 'vat%')->pluck('last_number', 'kind'));
        foreach ($numbers as $kind => $last) {
            DB::statement(<<<'SQL'
                INSERT INTO document_counters (tenant_id, kind, last_number) VALUES (?, ?, ?)
                ON CONFLICT (tenant_id, kind) DO UPDATE SET last_number = greatest(document_counters.last_number, excluded.last_number)
            SQL, [$to->id, $kind, $last]);
        }
    }

    private function moveAccount(Tenant $from, Tenant $to): void
    {
        TenantContext::asPlatform(function () use ($from, $to) {
            // Payments first, in the order BillingService takes its locks. One that is being confirmed right now is
            // finished before the move or finds the new books after it.
            SubscriptionPayment::where('tenant_id', $from->id)->orderBy('id')->lockForUpdate()->pluck('id');
            foreach ([SubscriptionInvoice::class, Subscription::class, SupportTicket::class] as $model) {
                $model::where('tenant_id', $from->id)->update(['tenant_id' => $to->id]);
            }
        });
    }
}
