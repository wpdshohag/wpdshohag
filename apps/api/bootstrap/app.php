<?php

use App\Http\Middleware\PlatformAccess;
use App\Http\Middleware\RequirePermission;
use App\Http\Middleware\SecurityHeaders;
use App\Http\Middleware\SelectShop;
use Illuminate\Contracts\Auth\Middleware\AuthenticatesRequests;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        apiPrefix: 'api/v1',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->append(SecurityHeaders::class);
        $middleware->statefulApi();
        $middleware->throttleApi();
        $middleware->redirectGuestsTo(fn () => null);
        $middleware->alias(['shop' => SelectShop::class, 'can.shop' => RequirePermission::class, 'platform' => PlatformAccess::class]);
        $middleware->appendToPriorityList(AuthenticatesRequests::class, PlatformAccess::class);
        // The shop must be verified before a route record is looked up.
        $middleware->appendToPriorityList(AuthenticatesRequests::class, SelectShop::class);
        $middleware->appendToPriorityList(SelectShop::class, RequirePermission::class);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(fn (Request $request) => $request->is('api/*') || $request->expectsJson());
        $exceptions->render(fn (ThrottleRequestsException $e) => response()->json(
            ['code' => 'too_many_requests', 'message' => 'Too many attempts. Wait and try again.'], 429, $e->getHeaders(),
        ));
    })->create();
