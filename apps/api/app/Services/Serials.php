<?php

namespace App\Services;

use App\Exceptions\DomainRuleException;
use App\Models\Branch;
use App\Models\PurchaseItem;
use App\Models\SaleItem;
use App\Models\Serial;
use App\Support\TenantContext;
use Brick\Math\BigDecimal;

/** IMEI and serial numbers: where each single piece is. The number of pieces in stock stays with Stock. */
final class Serials
{
    public function __construct(private TenantContext $context) {}

    public const IN_STOCK = 'in_stock';

    public const SOLD = 'sold';

    public const DAMAGED = 'damaged';

    public const SENT_BACK = 'sent_back';

    /** @return list<string> the numbers in one spelling, each once */
    public static function clean(?array $serials): array
    {
        $clean = array_values(array_filter(array_map(fn ($s) => mb_strtoupper(preg_replace('/\s+/u', '', (string) $s)), $serials ?? []), fn ($s) => $s !== ''));
        if ($twice = array_values(array_diff_assoc($clean, array_unique($clean)))) {
            throw new DomainRuleException('serial_repeated', 'The same serial number is there twice.', 409, ['serial' => $twice[0]]);
        }

        return $clean;
    }

    public static function assertCount(array $serials, BigDecimal $quantity, string $name): void
    {
        if (! $quantity->isEqualTo(count($serials))) {
            throw new DomainRuleException('serials_required', "Enter one serial number for each piece of {$name}.", 409, ['name' => $name, 'needed' => (string) $quantity->strippedOfTrailingZeros(), 'given' => (string) count($serials)]);
        }
    }

    public function receive(string $variantId, string $name, array $serials, PurchaseItem $item): void
    {
        $known = $this->find($variantId, $serials);
        foreach ($serials as $number) {
            $serial = $known[$number] ?? new Serial(['variant_id' => $variantId, 'serial' => $number]);
            if ($serial->exists && $serial->status === self::IN_STOCK) {
                throw new DomainRuleException('serial_exists', "{$number} is already in stock.", 409, ['serial' => $number, 'name' => $name]);
            }
            $serial->fill(['status' => self::IN_STOCK, 'branch_id' => $this->context->branch()->id, 'purchase_item_id' => $item->id, 'sale_item_id' => null])->save();
        }
    }

    /** The first number that cannot be sold. A number never seen before is fine: the goods may be older than Khatapati here. */
    public function problem(string $variantId, string $name, array $serials): ?DomainRuleException
    {
        foreach ($this->find($variantId, $serials) as $serial) {
            if ($serial->status === self::IN_STOCK && $serial->branch_id !== $this->context->branch()->id) {
                return new DomainRuleException('serial_elsewhere', "{$serial->serial} is in another branch.", 409, ['serial' => $serial->serial, 'name' => $name, 'branch' => Branch::find($serial->branch_id)->name ?? '']);
            }
            if ($serial->status !== self::IN_STOCK) {
                return new DomainRuleException('serial_unavailable', "{$serial->serial} is not in stock.", 409, ['serial' => $serial->serial, 'name' => $name, 'status' => $serial->status]);
            }
        }

        return null;
    }

    public function sell(string $variantId, array $serials, SaleItem $item): void
    {
        $known = $this->find($variantId, $serials);
        foreach ($serials as $number) {
            $serial = $known[$number] ?? new Serial(['variant_id' => $variantId, 'serial' => $number]);
            // An offline sale may name a piece that is already gone. The sale is flagged, and the first owner stays.
            if (! $serial->exists || $serial->status === self::IN_STOCK) {
                $serial->fill(['status' => self::SOLD, 'branch_id' => $this->context->branch()->id, 'sale_item_id' => $item->id])->save();
            }
        }
    }

    /** Pieces of one sale line come back. Without $serials, all that are still with the customer. */
    public function takeBack(SaleItem $item, ?array $serials, string $status): void
    {
        $sold = Serial::where('sale_item_id', $item->id)->where('status', self::SOLD)->when($serials !== null, fn ($q) => $q->whereIn('serial', $serials))->get();
        if ($serials !== null && $sold->count() !== count($serials)) {
            $missing = array_values(array_diff($serials, $sold->pluck('serial')->all()));
            throw new DomainRuleException('serial_not_sold_here', "{$missing[0]} is not on this receipt.", 409, ['serial' => $missing[0]]);
        }
        $sold->each->update(['status' => $status, 'sale_item_id' => null]);
    }

    /** Pieces go to another branch. Each must be in stock here. A number never seen before is written down now. */
    public function transfer(string $variantId, string $name, array $serials, string $toBranchId): void
    {
        if ($problem = $this->problem($variantId, $name, $serials)) {
            throw $problem;
        }
        $known = $this->find($variantId, $serials);
        foreach ($serials as $number) {
            ($known[$number] ?? new Serial(['variant_id' => $variantId, 'serial' => $number]))->fill(['status' => self::IN_STOCK, 'branch_id' => $toBranchId])->save();
        }
    }

    public function sendBack(PurchaseItem $item, array $serials): void
    {
        $here = Serial::where('purchase_item_id', $item->id)->where('status', self::IN_STOCK)->where('branch_id', $this->context->branch()->id)->whereIn('serial', $serials)->get();
        if ($here->count() !== count($serials)) {
            $missing = array_values(array_diff($serials, $here->pluck('serial')->all()));
            throw new DomainRuleException('serial_unavailable', "{$missing[0]} is not in stock from this bill.", 409, ['serial' => $missing[0], 'name' => $item->name, 'status' => 'unknown']);
        }
        $here->each->update(['status' => self::SENT_BACK]);
    }

    /** @return array<string, Serial> */
    private function find(string $variantId, array $serials): array
    {
        return $serials ? Serial::where('variant_id', $variantId)->whereIn('serial', $serials)->get()->keyBy('serial')->all() : [];
    }
}
