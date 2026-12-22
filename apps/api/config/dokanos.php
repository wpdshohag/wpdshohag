<?php

return [
    // log (local only), screen (test sites only) or none. See OtpService.
    'otp_driver' => env('OTP_DRIVER', 'none'),
];
