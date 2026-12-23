<?php

namespace App\Http\Middleware;

use App\Exceptions\DomainRuleException;
use App\Support\TenantContext;
use Closure;
use Illuminate\Http\Request;

/** Runs after auth:platform. Opens billing, support and SMS records, and nothing of a shop's trade. */
final class PlatformAccess
{
    public function __construct(private TenantContext $context) {}

    public function handle(Request $request, Closure $next)
    {
        if (! $request->user('platform')?->is_active) {
            throw new DomainRuleException('forbidden', 'This account is switched off.', 403);
        }

        return TenantContext::asPlatform(fn () => $next($request));
    }

    public function terminate(): void
    {
        $this->context->leave();
    }
}
