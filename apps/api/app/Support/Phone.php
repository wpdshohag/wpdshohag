<?php

namespace App\Support;

final class Phone
{
    /** Returns 01XXXXXXXXX for any common way of writing a Bangladeshi mobile number, or null. */
    public static function normalize(?string $input): ?string
    {
        $digits = preg_replace('/\D/', '', self::latinDigits((string) $input));
        $digits = preg_replace('/^(00)?88(?=01)/', '', $digits);

        return preg_match('/^01[3-9]\d{8}$/', $digits) ? $digits : null;
    }

    /** A Bangla keyboard types Bangla digits, but numbers are stored with Latin ones. */
    public static function latinDigits(string $text): string
    {
        return strtr($text, array_combine(
            ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'],
            ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
        ));
    }
}
