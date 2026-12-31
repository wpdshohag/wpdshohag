<?php

namespace App\Services;

use App\Exceptions\DomainRuleException;
use App\Models\SubscriptionInvoice;
use App\Models\SubscriptionPayment;
use App\Models\Tenant;
use App\Support\TenantContext;
use Illuminate\Support\Facades\DB;

/**
 * Erases one shop for good, with all its books, open and closed. This is the only code that removes a shop's records,
 * and only the platform's staff reach it.
 *
 * What stays: paid bills of the platform without the shop's name or phone, the platform's own log, and the accounts of
 * the people, who may work in other shops too.
 */
final class ShopEraser
{
    /** Before the shop's own records, because some of these point to them. */
    private const AROUND = ['assistant_questions', 'notices', 'sms_messages', 'shop_days', 'support_messages', 'support_tickets', 'subscriptions', 'tenant_user_memberships'];

    private const NAME = 'মুছে ফেলা দোকান';

    /** @return array{name: string, sales: int} what was erased, for the log */
    public function erase(string $id, string $confirmedName): array
    {
        return TenantContext::asPlatform(fn () => DB::transaction(function () use ($id, $confirmedName) {
            // Only the books in use name a shop. The first books are the lock that ShopBooks takes too, so books cannot change hands meanwhile.
            $shop = Tenant::query()->open()->findOrFail($id);
            Tenant::whereKey($shop->first_id ?? $shop->id)->lockForUpdate()->firstOrFail();
            $shop = Tenant::query()->open()->lockForUpdate()->findOrFail($id);
            if ($shop->name !== $confirmedName) {
                throw new DomainRuleException('shop_name_differs', 'The name does not match this shop.');
            }
            // Blocking comes first, on its own. It stops the tills, and leaves a moment to think again.
            if (! $shop->blocked_at) {
                throw new DomainRuleException('shop_not_blocked', 'Block the shop first.', 409);
            }
            $this->assertNoMoneyOnTheWay($shop);

            $erased = ['name' => $shop->name, 'sales' => 0];
            foreach ($shop->allBooks() as $books) {
                $erased['sales'] += $this->eraseBooks($books);
            }

            return $erased;
        }));
    }

    private function assertNoMoneyOnTheWay(Tenant $shop): void
    {
        $open = SubscriptionPayment::whereIn('tenant_id', $shop->allBooks())
            ->where(fn ($q) => $q->where('status', 'waiting')->orWhere(fn ($q) => $q->where('status', 'started')->where('gateway', 'sslcommerz')->where('created_at', '>', now()->subDays(3))));
        if ($open->exists()) {
            throw new DomainRuleException('payment_open', 'A payment of this shop is not settled yet.', 409);
        }
    }

    private function eraseBooks(string $id): int
    {
        return TenantContext::within($id, function () use ($id) {
            $mine = fn (string $table) => DB::table($table)->where('tenant_id', $id);
            DB::select("SELECT set_config('app.erase_shop', ?, true)", [$id]);
            $sales = $mine('sales')->count();
            foreach ([...self::AROUND, ...array_reverse(ShopBackup::TABLES)] as $table) {
                $mine($table)->delete();
            }
            // Money we received is part of our own accounts. Who sent it is not needed for that. The transaction ID
            // stays, so that one transfer can never pay twice.
            $paid = SubscriptionInvoice::where('tenant_id', $id)->where('status', 'paid')->pluck('id');
            $mine('subscription_payments')->whereNotIn('invoice_id', $paid)->delete();
            $mine('subscription_invoices')->whereNotIn('id', $paid)->delete();
            $mine('subscription_payments')->update(['sender' => null, 'details' => null, 'note' => null]);
            $mine('subscription_invoices')->update(['user_id' => null]);
            DB::table('users')->where('managed_by', $id)->update(['managed_by' => null]);
            DB::table('shop_logos')->whereIn('id', Tenant::whereKey($id)->select('logo_id'))->delete();
            // The owner's account stays linked, so a person whose shop was erased does not get a second free trial.
            Tenant::whereKey($id)->firstOrFail()->forceFill([
                'name' => self::NAME, 'phone' => null, 'address' => null, 'vat_number' => null, 'vat_signer_name' => null, 'vat_signer_title' => null,
                'blocked_reason' => null, 'last_used_on' => null, 'archived_at' => now(), 'erased_at' => now(),
            ])->save();
            DB::select("SELECT set_config('app.erase_shop', '', true)");

            return $sales;
        });
    }
}
