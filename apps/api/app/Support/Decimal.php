<?php

namespace App\Support;

use Brick\Math\BigDecimal;
use Brick\Math\RoundingMode;

/** Exact decimal helpers. Floats are never accepted. */
final class Decimal
{
    public static function of(BigDecimal|string|int|null $value): BigDecimal
    {
        return BigDecimal::of($value ?? 0);
    }

    public static function money(BigDecimal|string|int|null $value): BigDecimal
    {
        return self::of($value)->toScale(2, RoundingMode::HalfUp);
    }

    /** @param iterable<BigDecimal|string|int> $values */
    public static function sum(iterable $values): BigDecimal
    {
        $total = BigDecimal::zero();
        foreach ($values as $value) {
            $total = $total->plus($value);
        }

        return self::money($total);
    }

    /**
     * Shares an amount across lines by value. The shares always add up to the amount exactly.
     *
     * @param  list<BigDecimal>  $weights
     * @return list<BigDecimal>
     */
    public static function allocate(BigDecimal $amount, array $weights): array
    {
        $remainingWeight = self::of(0);
        foreach ($weights as $weight) {
            $remainingWeight = $remainingWeight->plus($weight);
        }

        $shares = [];
        foreach ($weights as $weight) {
            $share = $remainingWeight->isZero()
                ? self::money(0)
                : $amount->multipliedBy($weight)->dividedBy($remainingWeight, 2, RoundingMode::HalfUp);
            $shares[] = $share;
            $amount = $amount->minus($share);
            $remainingWeight = $remainingWeight->minus($weight);
        }

        return $shares;
    }
}
