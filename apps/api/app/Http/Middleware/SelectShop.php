<?php

namespace App\Http\Middleware;

use App\Exceptions\DomainRuleException;
use App\Models\Membership;
use App\Models\Tenant;
use App\Support\TenantContext;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** Turns the shop selector header into a verified shop. The header alone grants nothing. */
final class SelectShop
{
    public function __construct(private TenantContext $context) {}

    public function handle(Request $request, Closure $next)
    {
        $shopId = $request->header('X-Shop-Id', '');
        TenantContext::identify($request->user()->id);

        $membership = Str::isUuid($shopId)
            ? Membership::with('tenant')->where('user_id', $request->user()->id)
                ->where('tenant_id', $shopId)->usable()->first()
            : null;
        if (! $membership) {
            throw new DomainRuleException('shop_not_available', 'This shop is not available to you.', 403);
        }

        if ($request->user()->must_change_password) {
            throw new DomainRuleException('password_change_required', 'Choose your own password first.', 403);
        }

        $tenant = $membership->tenant;
        if ($tenant->blocked_at) {
            throw new DomainRuleException('shop_blocked', 'This shop is closed by Khatapati. Contact support.', 403, array_filter(['reason' => $tenant->blocked_reason]));
        }
        if ($tenant->archived_at) {
            $this->assertLateSale($request, $tenant);
        }
        $today = now($tenant->timezone)->toDateString();
        if ($tenant->last_used_on?->toDateString() !== $today) {
            $tenant->forceFill(['last_used_on' => $today])->saveQuietly();
            TenantContext::asPlatform(fn () => DB::table('shop_days')->insertOrIgnore(['tenant_id' => $tenant->id, 'day' => $today]));
        }

        $this->context->enter($membership->tenant, $membership->role, $membership->allowed(), $membership->branch_id);
        if ($branch = $request->header('X-Branch-Id')) {
            $this->context->useBranch($branch);
        }
        // A closed branch can still be looked at, and opened again.
        if (! $this->context->branch()->is_active && ! $request->isMethodSafe() && ! $request->routeIs('branches.*')) {
            throw new DomainRuleException('branch_closed', 'This branch is closed.', 409, ['branch' => $this->context->branch()->name]);
        }

        return $next($request);
    }

    /**
     * The shop started again and these books are closed. Only a sale made without internet before that may still
     * come in: it belongs here, and refusing it would lose it.
     */
    private function assertLateSale(Request $request, Tenant $books): void
    {
        $open = Tenant::query()->sameShop($books)->open()->value('id');
        $works = $open && Membership::where('user_id', $request->user()->id)->where('tenant_id', $open)->usable()->exists();
        if (! $works) {
            throw new DomainRuleException('shop_not_available', 'This shop is not available to you.', 403);
        }
        if (! $request->routeIs('sales.store') || ! $request->boolean('offline')) {
            throw new DomainRuleException('shop_replaced', 'The shop has started new books.', 409, ['shop' => $open]);
        }
    }

    public function terminate(): void
    {
        $this->context->leave();
    }
}
