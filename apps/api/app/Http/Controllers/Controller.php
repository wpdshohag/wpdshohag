<?php

namespace App\Http\Controllers;

use App\Support\Phone;
use Closure;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

abstract class Controller
{
    protected const MONEY = ['numeric', 'min:0', 'max:99999999', 'regex:/^\d+(\.\d{1,2})?$/'];

    protected const QUANTITY = ['numeric', 'gt:0', 'max:9999999', 'regex:/^\d+(\.\d{1,3})?$/'];

    protected const VAT_RATE = ['numeric', 'min:0', 'max:50', 'regex:/^\d+(\.\d{1,2})?$/'];

    protected function data(mixed $data, int $status = 200): JsonResponse
    {
        return response()->json(['data' => $data], $status);
    }

    protected function page(LengthAwarePaginator $page, callable $map, array $extra = []): JsonResponse
    {
        return response()->json([
            'data' => $page->getCollection()->map($map)->values(),
            'meta' => ['page' => $page->currentPage(), 'pages' => $page->lastPage(), 'total' => $page->total()] + $extra,
        ]);
    }

    /** Replaces the phone in the request with its standard form before validation. */
    protected function normalizePhone(Request $request): void
    {
        if (filled($request->input('phone'))) {
            $request->merge(['phone' => Phone::normalize((string) $request->input('phone')) ?? $request->input('phone')]);
        }
    }

    protected static function phoneRule(): Closure
    {
        return function (string $attribute, mixed $value, Closure $fail) {
            if (Phone::normalize((string) $value) !== $value) {
                $fail('Enter a valid Bangladeshi mobile number.');
            }
        };
    }
}
