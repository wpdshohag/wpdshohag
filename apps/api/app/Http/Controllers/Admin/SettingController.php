<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Plan;
use App\Models\PlatformSetting;
use App\Services\Billing\ManualTransfer;
use App\Services\GoogleSignIn;
use App\Services\PlatformLog;
use App\Services\Sms\SmsAccount;
use App\Services\Sms\SmsService;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class SettingController extends Controller
{
    private const PHONES = ['bkash', 'nagad', 'support_phone'];

    public function show()
    {
        return $this->data([
            ...array_fill_keys(['bkash', 'nagad'], null), ...PlatformSetting::read(ManualTransfer::SETTING, []),
            'support_phone' => PlatformSetting::read('support_phone'), 'support_email' => PlatformSetting::read('support_email'),
            'sms' => SmsAccount::describe(), 'google' => GoogleSignIn::settings(),
            'plans' => Plan::orderBy('position')->get()->map(fn (Plan $p) => $p->only('id', 'name_bn', 'name_en', 'monthly_price', 'max_products', 'max_staff', 'monthly_sms', 'max_branches', 'monthly_questions')),
        ]);
    }

    public function update(Request $request, PlatformLog $log)
    {
        $this->normalizePhone($request, ...self::PHONES);
        $data = $request->validate(array_fill_keys(self::PHONES, ['present', 'nullable', self::phoneRule()]) + ['support_email' => ['sometimes', 'nullable', 'email', 'max:120']]);
        PlatformSetting::write(ManualTransfer::SETTING, ['bkash' => $data['bkash'], 'nagad' => $data['nagad']]);
        PlatformSetting::write('support_phone', $data['support_phone']);
        if (array_key_exists('support_email', $data)) {
            PlatformSetting::write('support_email', $data['support_email']);
        }
        $log->record('settings.updated', data: $data);

        return $this->show();
    }

    /** The client ID is no secret: every sign-in shows it in the address bar. Empty turns the button off everywhere. */
    public function google(Request $request, PlatformLog $log)
    {
        $data = $request->validate([
            'client_id' => ['present', 'nullable', 'string', 'max:200', 'regex:/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/'],
            'android' => ['required', 'boolean'],
        ]);
        PlatformSetting::write(GoogleSignIn::SETTING, $data['client_id'] ? ['client_id' => $data['client_id'], 'android' => (bool) $data['android']] : null);
        $log->record('google.updated');

        return $this->show();
    }

    /** The key is kept encrypted, is never shown again and is not written to the log. */
    public function sms(Request $request, PlatformLog $log)
    {
        $saved = SmsAccount::saved();
        $data = $request->validate([
            'provider' => ['required', Rule::in(array_keys(SmsAccount::PROVIDERS))],
            // Left empty, the saved key stays, as long as it is for the same provider.
            'key' => [Rule::requiredIf($saved === null || $saved['provider'] !== $request->input('provider')), 'nullable', 'string', 'min:10', 'max:200', 'regex:/^\S+$/'],
            'sender' => ['present', Rule::requiredIf($request->input('provider') === 'bulksmsbd'), 'nullable', 'string', 'max:20'],
        ]);
        SmsAccount::save($data['provider'], $data['key'] ?? $saved['key'], $data['sender']);
        $log->record('sms.connected', data: ['provider' => $data['provider'], 'sender' => $data['sender']]);

        return $this->show();
    }

    public function forgetSms(PlatformLog $log)
    {
        SmsAccount::forget();
        $log->record('sms.removed');

        return $this->show();
    }

    /** Asks the provider now, so a wrong key or an empty account shows at once. */
    public function smsBalance()
    {
        return $this->data(['balance' => SmsAccount::gateway()?->balance()]);
    }

    public function testSms(Request $request, SmsService $sms, PlatformLog $log)
    {
        $this->normalizePhone($request, 'phone');
        $data = $request->validate(['phone' => ['required', self::phoneRule()]]);
        $message = $sms->sendTest($data['phone']);
        $log->record('sms.tested', data: ['status' => $message->status]);

        return $this->data($message->only('status', 'error'));
    }

    /** A new price or limit counts from now on. Time that a shop already bought keeps running. */
    public function plan(Request $request, string $plan, PlatformLog $log)
    {
        $plan = Plan::findOrFail($plan);
        $data = $request->validate([
            'name_bn' => ['required', 'string', 'max:60'], 'name_en' => ['required', 'string', 'max:60'],
            'monthly_price' => ['required', ...self::MONEY, $plan->id === Plan::FREE ? 'in:0' : 'min:10'],
            'max_products' => ['present', 'nullable', 'integer', 'min:1', 'max:1000000'],
            'max_staff' => ['present', 'nullable', 'integer', 'min:0', 'max:10000'],
            'monthly_sms' => ['required', 'integer', 'min:0', 'max:100000'],
            'max_branches' => ['present', 'nullable', 'integer', 'min:1', 'max:1000'],
            'monthly_questions' => ['required', 'integer', 'min:0', 'max:100000'],
        ]);
        $plan->fill($data);
        $changes = $plan->getDirty();
        $plan->save();
        if ($changes) {
            $log->record('plan.updated', data: ['plan' => $plan->id] + $changes);
        }

        return $this->show();
    }
}
