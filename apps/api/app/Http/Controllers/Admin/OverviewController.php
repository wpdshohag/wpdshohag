<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\PlatformEvent;
use App\Models\PlatformSetting;
use App\Models\SmsMessage;
use App\Services\Billing\BillingService;
use App\Services\OtpService;
use App\Services\PlatformFigures;
use App\Services\Sms\SmsService;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class OverviewController extends Controller
{
    public function show(Request $request, PlatformFigures $figures)
    {
        $data = $request->validate(['days' => ['nullable', 'integer', 'in:30,90']]);

        return $this->data($figures->overview((int) ($data['days'] ?? 30)));
    }

    public function waiting(PlatformFigures $figures)
    {
        return $this->data($figures->waiting());
    }

    /** Each line is measured now. Nothing here is assumed to be fine. */
    public function health(BillingService $billing, SmsService $sms, OtpService $codes)
    {
        $daily = PlatformSetting::read('daily_run_at');
        $free = @disk_free_space(storage_path());
        $lastSms = SmsMessage::where('created_at', '>=', now()->subDay())->selectRaw("count(*) AS total, sum(CASE WHEN status = 'sent' THEN 0 ELSE 1 END) AS failed")->toBase()->first();

        return $this->data([
            'environment' => app()->environment(),
            'php' => PHP_VERSION,
            'database' => DB::selectOne("SELECT current_setting('server_version') AS version, pg_database_size(current_database()) AS size"),
            'disk_free' => $free === false ? null : (int) $free,
            'daily_run_at' => $daily,
            'daily_run_ok' => $daily !== null && CarbonImmutable::parse($daily)->isAfter(now()->subHours(26)),
            'sms' => ['connected' => $sms->isConnected(), 'last_day' => (int) $lastSms->total, 'failed' => (int) $lastSms->failed],
            'gateways' => array_keys($billing->openGateways()),
            'codes' => $codes->driver(),
        ]);
    }

    public function events()
    {
        return $this->page(
            PlatformEvent::with(['admin:id,name', 'tenant:id,name,erased_at'])->latest('created_at')->orderByDesc('id')->paginate(50),
            fn (PlatformEvent $e) => $e->only('id', 'action', 'data', 'created_at') + ['admin' => $e->admin?->name, 'shop' => $e->tenant?->erased_at ? null : $e->tenant?->only('id', 'name')],
        );
    }
}
