<?php

namespace App\Services;

use App\Enums\Account;
use App\Enums\PaymentMethod;
use App\Exceptions\DomainRuleException;
use App\Models\Payment;
use App\Models\ProductVariant;
use App\Models\Purchase;
use App\Models\PurchaseItem;
use App\Models\Supplier;
use App\Support\Decimal;
use App\Support\TenantContext;

final class PurchaseService
{
    public function __construct(
        private TenantContext $context,
        private Documents $documents,
        private Stock $stock,
        private Ledger $ledger,
        private Lots $lots,
        private Serials $serials,
    ) {}

    /** Records goods received: stock, average cost, payable and payment move together. */
    public function create(array $data): Purchase
    {
        return $this->documents->once(Purchase::class, $data['client_id'], $data, function (string $hash) use ($data) {
            $variants = ProductVariant::with('product')->whereIn('id', array_column($data['items'], 'variant_id'))->get()->keyBy('id');
            $lines = [];
            foreach ($data['items'] as $item) {
                $variant = $variants->get($item['variant_id'])
                    ?? throw new DomainRuleException('product_unavailable', 'A product was not found.', 404, ['variant_id' => $item['variant_id']]);
                $quantity = Decimal::of($item['quantity']);
                $unitCost = Decimal::money($item['unit_cost']);
                $name = trim($variant->product->name.' '.$variant->label);
                $serials = Serials::clean($item['serials'] ?? null);
                if ($serials) {
                    Serials::assertCount($serials, $quantity, $name);
                }
                $lines[] = compact('variant', 'name', 'quantity', 'unitCost', 'serials') + ['batchNo' => filled($item['batch_no'] ?? null) ? trim($item['batch_no']) : null, 'expiresOn' => $item['expires_on'] ?? null] + ['total' => Decimal::money($unitCost->multipliedBy($quantity))];
            }

            $subtotal = Decimal::sum(array_column($lines, 'total'));
            $discount = Decimal::money($data['discount'] ?? 0);
            $total = $subtotal->minus($discount);
            $paid = Decimal::money($data['paid'] ?? 0);
            if ($total->isNegative()) {
                throw new DomainRuleException('discount_too_large', 'The discount is larger than the bill.');
            }
            if ($paid->isGreaterThan($total)) {
                throw new DomainRuleException('payment_too_large', 'The payment is larger than the bill.');
            }
            $due = $total->minus($paid);
            $supplier = isset($data['supplier_id'])
                ? (Supplier::find($data['supplier_id']) ?? throw new DomainRuleException('supplier_not_found', 'The supplier was not found.', 404))
                : null;
            if ($due->isPositive() && ! $supplier) {
                throw new DomainRuleException('supplier_required', 'Choose a supplier to buy on credit.');
            }

            $landed = Decimal::allocate($total, array_column($lines, 'total'));
            $rows = $this->stock->lock($variants->keys()->all());
            $now = now();
            $purchase = Purchase::create([
                'branch_id' => $this->context->branch()->id,
                'user_id' => auth()->id(),
                'client_id' => $data['client_id'],
                'client_hash' => $hash,
                'number' => $this->documents->nextNumber('purchase', 'P'),
                'supplier_id' => $supplier?->id,
                'reference' => $data['reference'] ?? null,
                'subtotal' => (string) $subtotal,
                'discount' => (string) $discount,
                'total' => (string) $total,
                'paid' => (string) $paid,
                'due' => (string) $due,
                'status' => 'posted',
                'occurred_at' => $now,
            ]);

            $method = PaymentMethod::from($data['method'] ?? 'cash');
            $journalLines = [
                Ledger::debit(Account::Inventory, $total),
                Ledger::credit($method->account(), $paid),
            ];
            if ($supplier) {
                $journalLines[] = Ledger::credit(Account::Payable, $total, supplierId: $supplier->id);
                $journalLines[] = Ledger::debit(Account::Payable, $paid, supplierId: $supplier->id);
            }
            $journal = $this->ledger->post('purchase', $journalLines, $now, $purchase);

            foreach ($lines as $index => $line) {
                $item = PurchaseItem::create([
                    'purchase_id' => $purchase->id,
                    'variant_id' => $line['variant']->id,
                    'name' => $line['name'],
                    'unit' => $line['variant']->product->unit,
                    'quantity' => (string) $line['quantity'],
                    'unit_cost' => (string) $line['unitCost'],
                    'line_total' => (string) $line['total'],
                    'landed_value' => (string) $landed[$index],
                    'serials' => $line['serials'] ?: null,
                    'batch_no' => $line['batchNo'],
                    'expires_on' => $line['expiresOn'],
                ]);
                $this->serials->receive($line['variant']->id, $line['name'], $line['serials'], $item);
                $row = $rows[$line['variant']->id];
                $this->stock->receive($row, 'purchase', $line['quantity'], $landed[$index], $journal, $purchase);
                if ($line['expiresOn']) {
                    $this->lots->receive($row, $line['quantity'], $line['expiresOn'], $line['batchNo']);
                    // Some of it may already be owed to sales made below zero.
                    $this->lots->fit($row);
                }
            }
            if ($paid->isPositive()) {
                Payment::create([
                    'journal_entry_id' => $journal->id,
                    'user_id' => auth()->id(),
                    'direction' => 'out',
                    'method' => $method,
                    'amount' => (string) $paid,
                    'supplier_id' => $supplier?->id,
                    'purchase_id' => $purchase->id,
                    'occurred_at' => $now,
                ]);
            }

            return $purchase;
        });
    }
}
