<?php

namespace App\Providers;

use Anthropic\Client as Claude;
use App\Services\Sms\LogSms;
use App\Services\Sms\SmsGateway;
use App\Services\Sms\SmsNetBd;
use App\Services\Sms\SmsService;
use App\Support\Phone;
use App\Support\TenantContext;
use GuzzleHttp\Client as Http;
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
        // One try only: the person is waiting, and asking again is their choice.
        $this->app->bind(Claude::class, fn () => new Claude(apiKey: config('dokanos.assistant.key'), requestOptions: ['transporter' => new Http(['timeout' => 60, 'connect_timeout' => 5]), 'maxRetries' => 0]));
        $this->app->when(SmsService::class)->needs(SmsGateway::class)->give(fn () => match (config('dokanos.sms.driver')) {
            'log' => $this->app->isProduction() ? null : new LogSms,
            'smsnetbd' => filled($key = config('dokanos.sms.smsnetbd.key')) ? new SmsNetBd($key, config('dokanos.sms.smsnetbd.sender')) : null,
            default => null,
        });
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
        RateLimiter::for('admin-login', fn (Request $request) => [
            Limit::perMinute(5)->by('admin|'.$request->ip()),
            Limit::perHour(20)->by('admin|'.mb_strtolower((string) $request->input('email'))),
        ]);
        RateLimiter::for('otp', fn (Request $request) => [
            Limit::perMinute(1)->by('otp|'.$phone($request)),
            Limit::perHour(5)->by('otp|'.$phone($request)),
            Limit::perHour(config('dokanos.otp_hourly_per_address'))->by('otp|'.$request->ip()),
        ]);
    }
}
