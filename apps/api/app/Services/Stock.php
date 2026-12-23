<?php

namespace App\Services;

use App\Enums\Account;
use App\Exceptions\DomainRuleException;
use App\Models\Inventory;
use App\Models\JournalEntry;
use App\Models\StockMovement;
use App\Support\Decimal;
use App\Support\TenantContext;
use Brick\Math\BigDecimal;
use Brick\Math\RoundingMode;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * The only writer of stock. Costing method: moving weighted average, kept as quantity and total value
 * per branch and variant. Value always equals the inventory account in the ledger.
 */
final class Stock
{
    public function __construct(private TenantContext $context, private Lots $lots, private Ledger $ledger) {}

    /**
     * Locks stock rows in a fixed order, so two sales can never deadlock or both take the last item.
     *
     * @param  list<string>  $variantIds
     * @param  ?string  $branchId  the open branch when left out
     * @return array<string, Inventory>
     */
    public function lock(array $variantIds, ?string $branchId = null): array
    {
        $variantIds = array_values(array_unique($variantIds));
        sort($variantIds);
        $scope = ['tenant_id' => $this->context->tenant()->id, 'branch_id' => $branchId ?? $this->context->branch()->id];

        DB::table('inventory')->insertOrIgnore(array_map(fn ($id) => $scope + [
            'id' => (string) Str::uuid7(), 'variant_id' => $id, 'created_at' => now(), 'updated_at' => now(),
        ], $variantIds));

        return Inventory::where('branch_id', $scope['branch_id'])->whereIn('variant_id', $variantIds)
            ->orderBy('variant_id')->lockForUpdate()->get()->keyBy('variant_id')->all();
    }

    /** Value that leaves stock with this quantity. Selling everything takes the full remaining value. */
    public function costOf(Inventory $row, BigDecimal $quantity): BigDecimal
    {
        $onHand = Decimal::of($row->quantity);
        if ($onHand->isPositive() && $onHand->isEqualTo($quantity)) {
            return Decimal::money($row->value);
        }
        if ($onHand->isPositive() && $onHand->isGreaterThan($quantity)) {
            return Decimal::of($row->value)->multipliedBy($quantity)->dividedBy($onHand, 2, RoundingMode::HalfUp);
        }

        // Stock goes below zero: take all remaining value, then use the last known cost for the shortage.
        $covered = $onHand->isPositive() ? $onHand : Decimal::of(0);
        $coveredValue = $onHand->isPositive() ? Decimal::of($row->value) : Decimal::of(0);

        return Decimal::money($coveredValue->plus($quantity->minus($covered)->multipliedBy($row->last_unit_cost)));
    }

    public function shortage(Inventory $row, BigDecimal $quantity, string $name): ?DomainRuleException
    {
        return $quantity->isGreaterThan($row->quantity)
            ? new DomainRuleException('insufficient_stock', "Not enough stock for {$name}.", 409, [
                'variant_id' => $row->variant_id, 'name' => $name, 'available' => $row->quantity,
            ])
            : null;
    }

    /** Goods arrive, and any sale made before they arrived gets its real cost. */
    public function receive(Inventory $row, string $type, BigDecimal $quantity, BigDecimal $value, JournalEntry $journal, Model $source): void
    {
        $shortValue = $this->shortageCorrection($row, $quantity, $value);
        $this->move($row, $type, $quantity, $value, $journal);
        if ($shortValue->isZero()) {
            return;
        }
        $fix = $this->ledger->post('cost_correction', [
            Ledger::debit(Account::CostOfGoods, $shortValue),
            Ledger::credit(Account::Inventory, $shortValue),
        ], $journal->occurred_at, $source, 'Cost difference on goods sold before they were received', branchId: $row->branch_id);
        $lastCost = $row->last_unit_cost;
        $this->move($row, 'cost_correction', Decimal::of(0), $shortValue->negated(), $fix);
        $row->update(['last_unit_cost' => $lastCost]);
    }

    /** Applies a signed quantity and value. The caller posts the matching ledger lines in $journal. */
    public function move(Inventory $row, string $type, BigDecimal $quantity, BigDecimal $value, JournalEntry $journal, ?string $reason = null): void
    {
        $newQuantity = Decimal::of($row->quantity)->plus($quantity);
        $row->quantity = (string) $newQuantity;
        $row->value = (string) Decimal::of($row->value)->plus($value);
        if (! $quantity->isZero() && ! $value->isZero()) {
            $row->last_unit_cost = (string) $value->dividedBy($quantity, 6, RoundingMode::HalfUp)->abs();
        }
        $row->save();
        if ($quantity->isNegative()) {
            $this->lots->fit($row);
        }

        StockMovement::create([
            'branch_id' => $row->branch_id,
            'variant_id' => $row->variant_id,
            'journal_entry_id' => $journal->id,
            'user_id' => auth()->id(),
            'type' => $type,
            'quantity' => (string) $quantity,
            'value' => (string) $value,
            'balance_after' => (string) $newQuantity,
            'reason' => $reason,
            'occurred_at' => $journal->occurred_at,
        ]);
    }

    /**
     * Goods sold below zero left at an estimated cost. When the real goods arrive, the difference
     * between estimated and real cost of the short quantity belongs to cost of goods sold.
     */
    private function shortageCorrection(Inventory $row, BigDecimal $quantity, BigDecimal $landed): BigDecimal
    {
        $onHand = Decimal::of($row->quantity);
        if (! $onHand->isNegative()) {
            return Decimal::money(0);
        }
        $short = $onHand->negated();
        if ($quantity->isLessThan($short)) {
            $covered = $quantity;
            $estimated = Decimal::money(Decimal::of($row->value)->negated()->multipliedBy($covered)->dividedBy($short, 2, RoundingMode::HalfUp));

            return $landed->minus($estimated);
        }
        $actual = $landed->multipliedBy($short)->dividedBy($quantity, 2, RoundingMode::HalfUp);

        return $actual->minus(Decimal::of($row->value)->negated());
    }
}
