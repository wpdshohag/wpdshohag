<?php

namespace App\Providers;

use App\Support\Phone;
use App\Support\TenantContext;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->scoped(TenantContext::class);
    }

    public function boot(): void
    {
        Model::shouldBeStrict(! $this->app->isProduction());

        $phone = fn (Request $request) => Phone::normalize((string) $request->input('phone')) ?? 'invalid';
        RateLimiter::for('api', fn (Request $request) => Limit::perMinute(240)->by($request->user()?->id ?: $request->ip()));
        RateLimiter::for('login', fn (Request $request) => [
            Limit::perMinute(5)->by('login|'.$phone($request).'|'.$request->ip()),
            Limit::perHour(30)->by('login|'.$phone($request)),
        ]);
        RateLimiter::for('otp', fn (Request $request) => [
            Limit::perMinute(1)->by('otp|'.$phone($request)),
            Limit::perHour(5)->by('otp|'.$phone($request)),
            Limit::perHour(20)->by('otp|'.$request->ip()),
        ]);
    }
}
