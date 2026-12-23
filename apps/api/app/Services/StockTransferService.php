<?php

namespace App\Services;

use App\Enums\Account;
use App\Exceptions\DomainRuleException;
use App\Models\Branch;
use App\Models\ProductVariant;
use App\Models\StockTransfer;
use App\Models\StockTransferItem;
use App\Support\Decimal;
use App\Support\TenantContext;

/**
 * Sends goods from the open branch to another one of the same shop. They leave and arrive in one step, at the
 * average cost they had, so a transfer is never profit or loss. A mistake is corrected by sending them back.
 */
final class StockTransferService
{
    public function __construct(
        private TenantContext $context,
        private Documents $documents,
        private Stock $stock,
        private Ledger $ledger,
        private Lots $lots,
        private Serials $serials,
        private ReportService $reports,
        private Audit $audit,
    ) {}

    /** @param array{client_id: string, to_branch_id: string, note?: ?string, items: list<array{variant_id: string, quantity: string, serials?: ?list<string>}>} $data */
    public function create(array $data): StockTransfer
    {
        return $this->documents->once(StockTransfer::class, $data['client_id'], $data, function (string $hash) use ($data) {
            $from = $this->context->branch();
            $to = Branch::whereKey($data['to_branch_id'])->where('is_active', true)->first();
            if (! $to || $to->id === $from->id) {
                throw new DomainRuleException('branch_not_available', 'Choose another branch.', 422);
            }
            $variants = ProductVariant::with('product')->whereIn('id', array_column($data['items'], 'variant_id'))->get()->keyBy('id');
            if ($variants->count() !== count($data['items'])) {
                throw new DomainRuleException('product_unavailable', 'A product in this list was not found.', 404);
            }

            // Both shelves are locked in one fixed order, so two transfers in opposite directions cannot block each other.
            $rows = [];
            foreach (collect([$from->id, $to->id])->sort() as $branchId) {
                $rows[$branchId] = $this->stock->lock($variants->keys()->all(), $branchId);
            }
            $lines = [];
            foreach ($data['items'] as $item) {
                $variant = $variants[$item['variant_id']];
                $name = trim($variant->product->name.' '.$variant->label);
                $quantity = Decimal::of($item['quantity']);
                $row = $rows[$from->id][$variant->id];
                if ($problem = $this->stock->shortage($row, $quantity, $name)) {
                    throw $problem;
                }
                $serials = Serials::clean($item['serials'] ?? null);
                if ($variant->product->tracks_serials || $serials) {
                    Serials::assertCount($serials, $quantity, $name);
                }
                $lines[] = compact('variant', 'name', 'quantity', 'serials', 'row') + ['value' => $this->stock->costOf($row, $quantity)];
            }

            $now = now();
            $value = Decimal::sum(array_column($lines, 'value'));
            $transfer = StockTransfer::create([
                'branch_id' => $from->id, 'to_branch_id' => $to->id, 'user_id' => auth()->id(),
                'client_id' => $data['client_id'], 'client_hash' => $hash, 'number' => $this->documents->nextNumber('stock_transfer', 'T'),
                'value' => (string) $value, 'note' => $data['note'] ?? null, 'occurred_at' => $now,
            ]);
            $out = $this->ledger->post('stock_sent', [Ledger::debit(Account::Transit, $value), Ledger::credit(Account::Inventory, $value)], $now, $transfer, $to->name);
            $in = $this->ledger->post('stock_arrived', [Ledger::debit(Account::Inventory, $value), Ledger::credit(Account::Transit, $value)], $now, $transfer, $from->name, branchId: $to->id);

            foreach ($lines as $line) {
                $id = $line['variant']->id;
                StockTransferItem::create([
                    'stock_transfer_id' => $transfer->id, 'variant_id' => $id, 'name' => $line['name'], 'unit' => $line['variant']->product->unit,
                    'quantity' => (string) $line['quantity'], 'value' => (string) $line['value'], 'serials' => $line['serials'] ?: null,
                ]);
                $lots = $this->lots->of($line['row']);
                $undated = $this->lots->undated($line['row'], $lots);
                $takes = $this->lots->choose($lots, $undated, $line['quantity'], $this->reports->today())['takes'];

                $arriving = $rows[$to->id][$id];
                $this->stock->receive($arriving, 'transfer_in', $line['quantity'], $line['value'], $in, $transfer);
                $this->lots->transfer($takes, $arriving);
                $this->stock->move($line['row'], 'transfer_out', $line['quantity']->negated(), $line['value']->negated(), $out);
                if ($line['serials']) {
                    $this->serials->transfer($id, $line['name'], $line['serials'], $to->id);
                }
            }
            $this->audit->record('stock.transferred', $transfer, ['number' => $transfer->number, 'from' => $from->name, 'to' => $to->name, 'products' => count($lines)]);

            return $transfer;
        });
    }
}
