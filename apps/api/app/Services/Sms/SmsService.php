<?php

namespace App\Services\Sms;

use App\Exceptions\DomainRuleException;
use App\Models\Customer;
use App\Models\SmsMessage;
use App\Services\Billing\Entitlements;
use App\Support\TenantContext;
use Illuminate\Support\Facades\DB;

/** Sends SMS and keeps a record of each one, with what the provider really answered. */
final class SmsService
{
    public function __construct(private ?SmsGateway $gateway, private Entitlements $plan, private TenantContext $context) {}

    public function isConnected(): bool
    {
        return $this->gateway !== null;
    }

    /** A message from the open shop to one of its customers. It counts against the plan's monthly messages. */
    public function toCustomer(Customer $customer, string $text): SmsMessage
    {
        $this->assertConnected();
        $tenant = $this->context->tenant()->id;
        $message = DB::transaction(function () use ($customer, $text, $tenant) {
            // One at a time per shop, so two tills cannot both use the last message of the month.
            DB::select('SELECT pg_advisory_xact_lock(hashtext(?))', ['sms'.$tenant]);
            $this->plan->assertRoomForSms(self::parts($text));

            return SmsMessage::create([
                'tenant_id' => $tenant, 'customer_id' => $customer->id, 'user_id' => auth()->id(), 'phone' => $customer->phone,
                'purpose' => 'due', 'body' => $text, 'parts' => self::parts($text), 'status' => 'sending', 'provider' => $this->gateway->name(),
            ]);
        });

        return $this->deliver($message, $text);
    }

    public function sendCode(string $phone, string $code): void
    {
        $this->assertConnected();
        // BulkSMSBD asks for these very words for codes. Other wordings may be held back.
        $text = "Your Khatapati OTP is {$code}";
        $message = TenantContext::asPlatform(fn () => $this->deliver(SmsMessage::create([
            'phone' => $phone, 'purpose' => 'code', 'parts' => self::parts($text), 'status' => 'sending', 'provider' => $this->gateway->name(),
        ]), $text));
        if ($message->status === 'failed') {
            throw new DomainRuleException('code_not_sent', 'The code could not be sent.', 422);
        }
    }

    /** The panel's own check that the account works. The answer is what the provider said. */
    public function sendTest(string $phone): SmsMessage
    {
        $this->assertConnected();
        $text = 'Khatapati test message. SMS is working.';

        return TenantContext::asPlatform(fn () => $this->deliver(SmsMessage::create([
            'phone' => $phone, 'purpose' => 'test', 'parts' => self::parts($text), 'status' => 'sending', 'provider' => $this->gateway->name(),
        ]), $text));
    }

    /** How many messages the network charges for. Bangla letters make each part shorter. */
    public static function parts(string $text): int
    {
        // The basic SMS alphabet, close enough for counting: plain ASCII without the characters that take two places.
        $plain = preg_match('/^[\x0A\x0D\x20-\x5A\x5F\x61-\x7A]*$/', $text) === 1;
        $length = $plain ? strlen($text) : intdiv(strlen(mb_convert_encoding($text, 'UTF-16BE', 'UTF-8')), 2);
        [$single, $joined] = $plain ? [160, 153] : [70, 67];

        return $length <= $single ? 1 : (int) ceil($length / $joined);
    }

    private function deliver(SmsMessage $message, string $text): SmsMessage
    {
        try {
            $message->fill(['reference' => $this->gateway->send($message->phone, $text), 'status' => 'sent']);
        } catch (SmsRefused $problem) {
            $message->fill(['status' => 'failed', 'error' => $problem->getMessage()]);
        } catch (SmsUncertain $problem) {
            $message->fill(['status' => 'unknown', 'error' => $problem->getMessage()]);
        }
        $message->save();

        return $message;
    }

    private function assertConnected(): void
    {
        if (! $this->isConnected()) {
            throw new DomainRuleException('sms_not_connected', 'No SMS provider is connected.', 409);
        }
    }
}
