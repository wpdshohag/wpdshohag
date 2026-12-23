<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Plan;
use App\Models\PlatformSetting;
use App\Services\Billing\ManualTransfer;
use App\Services\PlatformLog;
use App\Support\Phone;
use Illuminate\Http\Request;

class SettingController extends Controller
{
    private const PHONES = ['bkash', 'nagad', 'support_phone'];

    public function show()
    {
        return $this->data([
            ...array_fill_keys(['bkash', 'nagad'], null), ...PlatformSetting::read(ManualTransfer::SETTING, []),
            'support_phone' => PlatformSetting::read('support_phone'),
            'plans' => Plan::orderBy('position')->get()->map(fn (Plan $p) => $p->only('id', 'name_bn', 'name_en', 'monthly_price', 'max_products', 'max_staff', 'monthly_sms')),
        ]);
    }

    public function update(Request $request, PlatformLog $log)
    {
        foreach (self::PHONES as $field) {
            if (filled($request->input($field))) {
                $request->merge([$field => Phone::normalize((string) $request->input($field)) ?? $request->input($field)]);
            }
        }
        $data = $request->validate(array_fill_keys(self::PHONES, ['present', 'nullable', self::phoneRule()]));
        PlatformSetting::write(ManualTransfer::SETTING, ['bkash' => $data['bkash'], 'nagad' => $data['nagad']]);
        PlatformSetting::write('support_phone', $data['support_phone']);
        $log->record('settings.updated', data: $data);

        return $this->show();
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
