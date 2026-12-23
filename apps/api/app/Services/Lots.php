<?php

namespace App\Services;

use App\Exceptions\DomainRuleException;
use App\Models\Inventory;
use App\Models\LotMovement;
use App\Models\SaleItem;
use App\Models\StockLot;
use App\Support\Decimal;
use Brick\Math\BigDecimal;
use Illuminate\Support\Collection;

/**
 * The part of the stock whose expiry date is known. Lots count pieces only: value stays at the average cost in Stock.
 * They never hold more than the shelf does, and what they do not cover is stock without a known date.
 * Callers hold the lock on the inventory row, which also guards its lots.
 */
final class Lots
{
    public function receive(Inventory $row, BigDecimal $quantity, string $expiresOn, ?string $batchNo, string $type = 'purchase'): StockLot
    {
        $lot = StockLot::firstOrNew([
            'branch_id' => $row->branch_id, 'variant_id' => $row->variant_id, 'expires_on' => $expiresOn, 'batch_no' => filled($batchNo) ? trim($batchNo) : null,
        ], ['quantity' => '0']);
        $this->change($lot, $quantity, $type);

        return $lot;
    }

    /**
     * Chooses which lots a sale takes from: the soonest to expire first, then goods without a date, expired goods last.
     * Nothing is written. Lines of one product share $lots, so a second line sees what the first one took.
     *
     * @param  Collection<int, StockLot>  $lots
     * @return array{takes: list<array{lot: StockLot, quantity: BigDecimal}>, expired: BigDecimal}
     */
    public function choose(Collection $lots, BigDecimal &$undated, BigDecimal $quantity, string $day): array
    {
        $takes = [];
        $expired = Decimal::of(0);
        $isExpired = fn (StockLot $lot) => $lot->expires_on->toDateString() < $day;
        $from = function (Collection $some) use (&$quantity, &$takes) {
            $taken = Decimal::of(0);
            foreach ($some as $lot) {
                $part = BigDecimal::min($quantity, $lot->quantity);
                if ($part->isPositive()) {
                    $takes[] = ['lot' => $lot, 'quantity' => $part];
                    $lot->quantity = (string) Decimal::of($lot->quantity)->minus($part);
                    $quantity = $quantity->minus($part);
                    $taken = $taken->plus($part);
                }
            }

            return $taken;
        };
        $from($lots->reject($isExpired));
        $part = BigDecimal::min($quantity, BigDecimal::max($undated, 0));
        $undated = $undated->minus($part);
        $quantity = $quantity->minus($part);
        if ($quantity->isPositive()) {
            $expired = $from($lots->filter($isExpired));
        }

        return compact('takes', 'expired');
    }

    /** @param list<array{lot: StockLot, quantity: BigDecimal}> $takes */
    public function sell(array $takes, SaleItem $item): void
    {
        foreach ($takes as $take) {
            // choose() already lowered the lot.
            $take['lot']->save();
            LotMovement::create(['lot_id' => $take['lot']->id, 'sale_item_id' => $item->id, 'type' => 'sale', 'quantity' => (string) $take['quantity']->negated()]);
        }
    }

    /**
     * Goods with a date go to another branch together with their date.
     *
     * @param  list<array{lot: StockLot, quantity: BigDecimal}>  $takes
     */
    public function transfer(array $takes, Inventory $to): void
    {
        foreach ($takes as $take) {
            $take['lot']->save();
            LotMovement::create(['lot_id' => $take['lot']->id, 'type' => 'transfer_out', 'quantity' => (string) $take['quantity']->negated()]);
            $this->receive($to, $take['quantity'], $take['lot']->expires_on->toDateString(), $take['lot']->batch_no, 'transfer_in');
        }
        // Some of it may already be owed to sales made below zero.
        $this->fit($to);
    }

    /** Goods of a sale come back to the lots they left, the freshest first. */
    public function putBack(string $saleItemId, BigDecimal $quantity, string $type): void
    {
        $taken = LotMovement::where('sale_item_id', $saleItemId)->groupBy('lot_id')->selectRaw('lot_id, (-sum(quantity))::text AS quantity')->toBase()->pluck('quantity', 'lot_id');
        foreach (StockLot::whereIn('id', $taken->keys())->orderByDesc('expires_on')->get() as $lot) {
            $part = BigDecimal::min($quantity, $taken[$lot->id]);
            if ($part->isPositive()) {
                $this->change($lot, $part, $type, $saleItemId);
                $quantity = $quantity->minus($part);
            }
        }
    }

    /** Goods go back to the supplier from their own lot. If that lot is short, the rest came from elsewhere on the shelf. */
    public function sendBack(Inventory $row, BigDecimal $quantity, string $expiresOn, ?string $batchNo): void
    {
        $lot = $this->of($row)->first(fn (StockLot $lot) => $lot->expires_on->toDateString() === $expiresOn && $lot->batch_no === $batchNo);
        if ($lot) {
            $this->change($lot, BigDecimal::min($quantity, $lot->quantity)->negated(), 'purchase_return');
        }
    }

    public function remove(StockLot $lot, BigDecimal $quantity, string $type): void
    {
        if ($quantity->isGreaterThan($lot->quantity)) {
            throw new DomainRuleException('lot_too_small', 'This batch has less than that.', 409, ['available' => $lot->quantity]);
        }
        $this->change($lot, $quantity->negated(), $type);
    }

    /** After goods left some other way, such as a count, the lots shrink to the shelf. The oldest are taken to be gone. */
    public function fit(Inventory $row): void
    {
        $extra = $this->sum($lots = $this->of($row))->minus(BigDecimal::max(Decimal::of($row->quantity), 0));
        foreach ($lots as $lot) {
            if (! $extra->isPositive()) {
                return;
            }
            $part = BigDecimal::min($extra, $lot->quantity);
            $this->change($lot, $part->negated(), 'fit');
            $extra = $extra->minus($part);
        }
    }

    /** @return Collection<int, StockLot> soonest to expire first */
    public function of(Inventory $row): Collection
    {
        return StockLot::where('branch_id', $row->branch_id)->where('variant_id', $row->variant_id)->where('quantity', '>', 0)
            ->orderBy('expires_on')->orderBy('id')->get()->toBase();
    }

    public function undated(Inventory $row, ?Collection $lots = null): BigDecimal
    {
        return Decimal::of($row->quantity)->minus($this->sum($lots ?? $this->of($row)));
    }

    private function sum(Collection $lots): BigDecimal
    {
        return $lots->reduce(fn (BigDecimal $sum, StockLot $lot) => $sum->plus($lot->quantity), Decimal::of(0));
    }

    private function change(StockLot $lot, BigDecimal $quantity, string $type, ?string $saleItemId = null): void
    {
        $lot->quantity = (string) Decimal::of($lot->quantity)->plus($quantity);
        $lot->save();
        LotMovement::create(['lot_id' => $lot->id, 'sale_item_id' => $saleItemId, 'type' => $type, 'quantity' => (string) $quantity]);
    }
}
