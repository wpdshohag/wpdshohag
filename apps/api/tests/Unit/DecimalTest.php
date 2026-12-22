<?php

use App\Support\Decimal;
use App\Support\Phone;

it('shares an amount across lines without losing a paisa', function () {
    $shares = Decimal::allocate(Decimal::money('10'), array_map(Decimal::of(...), ['1', '1', '1']));

    expect(array_map(strval(...), $shares))->toBe(['3.33', '3.34', '3.33'])
        ->and((string) Decimal::sum($shares))->toBe('10.00');
});

it('accepts common ways to write a Bangladeshi number', function (string $input, ?string $expected) {
    expect(Phone::normalize($input))->toBe($expected);
})->with([
    ['01712-345678', '01712345678'],
    ['+880 1712 345678', '01712345678'],
    ['০১৭১২৩৪৫৬৭৮', '01712345678'],
    ['01212345678', null],
    ['0171234567', null],
]);
