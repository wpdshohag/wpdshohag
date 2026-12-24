<?php

return [
    // log (local only), screen (test sites only), sms or none. See OtpService.
    'otp_driver' => env('OTP_DRIVER', 'none'),
    // One internet address asks for at most this many codes an hour.
    'otp_hourly_per_address' => (int) env('OTP_HOURLY_PER_ADDRESS', 20),
    // All codes together in a day.
    'otp_daily_total' => (int) env('OTP_DAILY_TOTAL', 1000),

    'billing' => [
        'trial_plan' => 'business',
        'trial_days' => 14,
        // After the paid time ends, the plan keeps working this long.
        'grace_days' => 7,
        'months' => [1, 3, 6, 12],
        'sslcommerz' => [
            'store_id' => env('SSLCOMMERZ_STORE_ID'),
            'store_password' => env('SSLCOMMERZ_STORE_PASSWORD'),
            'sandbox' => (bool) env('SSLCOMMERZ_SANDBOX', true),
            // The gateway requires an email address. Shops do not give one, so the platform's own is used.
            'email' => env('BILLING_EMAIL'),
        ],
    ],

    'assistant' => [
        // Without a key the ready-made questions still work and free questions say that they are not connected.
        'key' => env('ANTHROPIC_API_KEY'),
        'model' => env('ASSISTANT_MODEL', 'claude-opus-5-6'),
    ],

    'android' => [
        // The app in apps/android opens full screen only when the site names the key it was signed with.
        'app_id' => env('ANDROID_APP_ID', 'com.floeb.dokanos'),
        'fingerprints' => array_values(array_filter(array_map(trim(...), explode(',', (string) env('ANDROID_FINGERPRINTS'))))),
    ],

    'mobile' => [
        // The newest build of apps/mobile that this site gives out. An older app on a phone then offers the download.
        'version' => 2,
        'file' => '/dokanos-app.apk',
    ],

    'sms' => [
        // none, log (local only), bulksmsbd or smsnetbd. An account typed in the platform panel comes first.
        'driver' => env('SMS_DRIVER', 'none'),
        'bulksmsbd' => ['key' => env('BULKSMSBD_API_KEY'), 'sender' => env('BULKSMSBD_SENDER_ID')],
        'smsnetbd' => ['key' => env('SMSNETBD_API_KEY'), 'sender' => env('SMSNETBD_SENDER_ID')],
    ],
];
