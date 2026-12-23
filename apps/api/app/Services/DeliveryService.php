<?php

namespace App\Services;

use App\Enums\Account;
use App\Enums\PaymentMethod;
use App\Enums\Permission;
use App\Exceptions\DomainRuleException;
use App\Models\CourierSettlement;
use App\Models\Customer;
use App\Models\Delivery;
use App\Models\Expense;
use App\Models\JournalEntry;
use App\Models\Payment;
use App\Models\Sale;
use App\Support\Decimal;
use App\Support\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Parcels and the money couriers collect. Until a parcel is delivered, its customer owes the money. From then the
 * courier does, and after the settlement it is in the shop's own account. So the same taka is never counted twice.
 */
final class DeliveryService
{
    private const OPEN = ['packed', 'sent'];

    public function __construct(
        private TenantContext $context,
        private Documents $documents,
        private Ledger $ledger,
        private MoneyService $money,
        private SaleService $sales,
        private Audit $audit,
    ) {}

    /** @param array{courier: string, tracking?: ?string, recipient: string, phone: string, address: string, note?: ?string, cod_amount: string} $data */
    public function create(Sale $sale, array $data): Delivery
    {
        return DB::transaction(function () use ($sale, $data) {
            $sale = Sale::whereKey($sale->id)->lockForUpdate()->firstOrFail();
            $this->context->assertHere($sale->branch_id);
            if ($sale->status !== 'posted') {
                throw new DomainRuleException('already_reversed', 'This sale is already cancelled.', 409);
            }
            if ($sale->deliveries()->whereNotIn('status', ['returned', 'cancelled'])->exists()) {
                throw new DomainRuleException('delivery_exists', 'This sale already has a delivery.', 409);
            }
            $this->checkAmount($sale, $data['cod_amount']);

            return Delivery::create($data + ['branch_id' => $sale->branch_id, 'user_id' => auth()->id(), 'sale_id' => $sale->id, 'customer_id' => $sale->customer_id, 'status' => 'packed']);
        });
    }

    /** Corrects the address, the tracking number or the amount before the parcel arrives. */
    public function update(Delivery $delivery, array $data): Delivery
    {
        return $this->change($delivery, self::OPEN, function (Delivery $delivery) use ($data) {
            if (isset($data['cod_amount'])) {
                $this->checkAmount($delivery->sale, $data['cod_amount']);
            }
            $delivery->update($data);
        });
    }

    public function send(Delivery $delivery): Delivery
    {
        return $this->change($delivery, ['packed'], fn (Delivery $d) => $d->update(['status' => 'sent', 'sent_at' => now()]));
    }

    /** The customer has the goods and paid the courier. The debt moves from the customer to the courier. */
    public function deliver(Delivery $delivery): Delivery
    {
        return $this->change($delivery, self::OPEN, function (Delivery $delivery) {
            $amount = Decimal::money($delivery->cod_amount);
            $now = now();
            $stamps = ['delivered_at' => $now, 'sent_at' => $delivery->sent_at ?? $now];
            if ($amount->isZero()) {
                // Paid before it was sent. Nothing is left to receive.
                $delivery->update($stamps + ['status' => 'settled', 'closed_at' => $now]);

                return;
            }
            $customer = Customer::withTrashed()->whereKey($delivery->customer_id)->lockForUpdate()->firstOrFail();
            $balance = $this->ledger->customerBalance($customer->id);
            if ($amount->isGreaterThan($balance)) {
                throw new DomainRuleException('more_than_due', 'The amount is more than the due.', 409, ['due' => (string) $balance]);
            }
            $this->ledger->post('cod_delivered', [
                Ledger::debit(Account::Courier, $amount),
                Ledger::credit(Account::Receivable, $amount, $customer->id),
            ], $now, $delivery, $delivery->courier);
            if (! $this->ledger->customerBalance($customer->id)->isPositive()) {
                $customer->update(['due_date' => null]);
            }
            $delivery->update($stamps + ['status' => 'delivered']);
        });
    }

    /** It was marked as delivered by mistake. The customer owes the money again. */
    public function undeliver(Delivery $delivery): Delivery
    {
        return $this->change($delivery, ['delivered'], function (Delivery $delivery) {
            $original = JournalEntry::where('source_type', 'Delivery')->where('source_id', $delivery->id)->where('type', 'cod_delivered')->latest('created_at')->orderByDesc('id')->firstOrFail();
            $this->ledger->reverse($original, 'cod_undone', $delivery->courier);
            $delivery->update(['status' => 'sent', 'delivered_at' => null]);
        });
    }

    /** The parcel came back, so the sale is cancelled and the goods are in stock again. */
    public function comeBack(Delivery $delivery, string $reason): Delivery
    {
        $this->context->authorize(Permission::ReverseSale);

        return $this->change($delivery, self::OPEN, function (Delivery $delivery) use ($reason) {
            $delivery->update(['status' => 'returned', 'closed_at' => now()]);
            $this->sales->reverse($delivery->sale, $reason);
        });
    }

    /** The customer collects it after all. The sale stays. */
    public function cancel(Delivery $delivery): Delivery
    {
        return $this->change($delivery, self::OPEN, fn (Delivery $d) => $d->update(['status' => 'cancelled', 'closed_at' => now()]));
    }

    /**
     * The courier hands over what it collected, less its charge. The whole amount is received and the charge is an
     * expense, so profit shows what delivery costs.
     *
     * @param  array{client_id: string, deliveries: list<string>, charge: string, method: string, reference?: ?string}  $data
     */
    public function settle(array $data): CourierSettlement
    {
        return $this->documents->once(CourierSettlement::class, $data['client_id'], $data, function (string $hash) use ($data) {
            $deliveries = Delivery::whereIn('id', $data['deliveries'])->orderBy('id')->lockForUpdate()->get();
            if ($deliveries->count() !== count($data['deliveries']) || $deliveries->contains(fn (Delivery $d) => $d->status !== 'delivered')) {
                throw new DomainRuleException('delivery_status', 'One of these deliveries is not waiting for money.', 409);
            }
            if ($deliveries->pluck('courier')->unique()->count() > 1) {
                throw new DomainRuleException('one_courier', 'Choose deliveries of one courier.', 422);
            }
            $deliveries->each(fn (Delivery $d) => $this->context->assertHere($d->branch_id));
            $courier = $deliveries->first()->courier;
            $gross = Decimal::sum($deliveries->pluck('cod_amount'));
            $charge = Decimal::money($data['charge']);
            if ($charge->isGreaterThan($gross)) {
                throw new DomainRuleException('charge_too_large', 'The charge is more than the money collected.', 422, ['gross' => (string) $gross]);
            }
            $method = PaymentMethod::from($data['method']);
            $number = $this->documents->nextNumber('courier_settlement', 'K');
            $expense = $charge->isZero() ? null : $this->money->expense([
                'client_id' => (string) Str::uuid(), 'category' => 'delivery', 'amount' => (string) $charge, 'method' => $method->value, 'note' => "{$courier} {$number}",
            ]);
            $settlement = CourierSettlement::create([
                'branch_id' => $this->context->branch()->id, 'user_id' => auth()->id(), 'client_id' => $data['client_id'], 'client_hash' => $hash, 'number' => $number,
                'courier' => $courier, 'gross' => (string) $gross, 'charge' => (string) $charge, 'received' => (string) $gross->minus($charge),
                'method' => $method, 'reference' => $data['reference'] ?? null, 'expense_id' => $expense?->id, 'status' => 'posted', 'occurred_at' => now(),
            ]);
            $journal = $this->ledger->post('courier_paid', [
                Ledger::debit($method->account(), $gross),
                Ledger::credit(Account::Courier, $gross),
            ], $settlement->occurred_at, $settlement, $courier);
            $this->payment($journal, 'in', $settlement);
            Delivery::whereIn('id', $deliveries->pluck('id'))->update(['status' => 'settled', 'settlement_id' => $settlement->id, 'closed_at' => now()]);

            return $settlement;
        });
    }

    /** The money did not arrive as written. The courier owes it again. */
    public function reverseSettlement(CourierSettlement $settlement, string $reason): CourierSettlement
    {
        return DB::transaction(function () use ($settlement, $reason) {
            $settlement = CourierSettlement::whereKey($settlement->id)->lockForUpdate()->firstOrFail();
            if ($settlement->status !== 'posted') {
                throw new DomainRuleException('already_reversed', 'This is already cancelled.', 409);
            }
            $this->context->assertHere($settlement->branch_id);
            $original = JournalEntry::where('source_type', 'CourierSettlement')->where('source_id', $settlement->id)->firstOrFail();
            $this->payment($this->ledger->reverse($original, 'courier_paid_reversal', $reason), 'out', $settlement);
            // The charge may have been cancelled by hand already.
            if ($expense = Expense::whereKey($settlement->expense_id)->where('status', 'posted')->first()) {
                $this->money->reverseExpense($expense, $reason);
            }
            Delivery::where('settlement_id', $settlement->id)->update(['status' => 'delivered', 'settlement_id' => null, 'closed_at' => null]);
            $settlement->update(['status' => 'reversed']);
            $this->audit->record('settlement.reversed', $settlement, ['number' => $settlement->number, 'amount' => $settlement->received, 'reason' => $reason]);

            return $settlement;
        });
    }

    private function change(Delivery $delivery, array $from, callable $work): Delivery
    {
        return DB::transaction(function () use ($delivery, $from, $work) {
            $delivery = Delivery::with('sale')->whereKey($delivery->id)->lockForUpdate()->firstOrFail();
            $this->context->assertHere($delivery->branch_id);
            if (! in_array($delivery->status, $from, true)) {
                throw new DomainRuleException('delivery_status', 'This delivery has already moved on.', 409, ['status' => $delivery->status]);
            }
            $work($delivery);

            return $delivery;
        });
    }

    private function checkAmount(Sale $sale, string $amount): void
    {
        if (Decimal::money($amount)->isGreaterThan($sale->due)) {
            throw new DomainRuleException('more_than_due', 'The amount is more than the due.', 409, ['due' => $sale->due]);
        }
    }

    private function payment(JournalEntry $journal, string $direction, CourierSettlement $settlement): void
    {
        Payment::create([
            'journal_entry_id' => $journal->id, 'user_id' => auth()->id(), 'direction' => $direction, 'method' => $settlement->method,
            'amount' => $settlement->gross, 'reference' => $settlement->reference, 'occurred_at' => $journal->occurred_at,
        ]);
    }
}
