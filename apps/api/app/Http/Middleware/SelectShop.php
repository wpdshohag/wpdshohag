<?php

namespace App\Http\Middleware;

use App\Exceptions\DomainRuleException;
use App\Models\Membership;
use App\Support\TenantContext;
use Closure;
use Illuminate\Http\Request;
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
                ->where('tenant_id', $shopId)->where('is_active', true)->first()
            : null;
        if (! $membership) {
            throw new DomainRuleException('shop_not_available', 'This shop is not available to you.', 403);
        }

        $this->context->enter($membership->tenant, $membership->role);

        return $next($request);
    }

    public function terminate(): void
    {
        $this->context->leave();
    }
}
