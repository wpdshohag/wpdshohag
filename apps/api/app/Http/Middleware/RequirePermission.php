<?php

namespace App\Http\Middleware;

use App\Enums\Permission;
use App\Support\TenantContext;
use Closure;
use Illuminate\Http\Request;

final class RequirePermission
{
    public function __construct(private TenantContext $context) {}

    public function handle(Request $request, Closure $next, string $permission)
    {
        $this->context->authorize(Permission::from($permission));

        return $next($request);
    }
}
