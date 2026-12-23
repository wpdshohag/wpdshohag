<?php

namespace App\Services\Sms;

use RuntimeException;

/** The provider did not take the message. Sending again is safe. */
final class SmsRefused extends RuntimeException {}
