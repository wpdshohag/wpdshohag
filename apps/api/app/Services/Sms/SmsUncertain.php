<?php

namespace App\Services\Sms;

use RuntimeException;

/** No clear answer. The message may have gone out, so it is not sent again by itself. */
final class SmsUncertain extends RuntimeException {}
