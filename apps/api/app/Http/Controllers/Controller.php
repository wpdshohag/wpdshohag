<?php

namespace App\Http\Controllers;

use App\Models\Branch;
use App\Support\Phone;
use App\Support\TenantContext;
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

    /** Replaces the phone numbers in the request with their standard form before validation. */
    protected function normalizePhone(Request $request, string ...$fields): void
    {
        foreach ($fields ?: ['phone'] as $field) {
            if (filled($request->input($field))) {
                $request->merge([$field => Phone::normalize((string) $request->input($field)) ?? $request->input($field)]);
            }
        }
    }

    /** What stands at the top of a paper. A branch may have its own phone and address. */
    protected function letterhead(Branch $branch): array
    {
        $tenant = app(TenantContext::class)->tenant();

        return [
            'name' => $tenant->name, 'phone' => $branch->phone ?? $tenant->phone, 'address' => $branch->address ?? $tenant->address,
            'vat_number' => $tenant->vat_number, 'branch' => $branch->is_main ? null : $branch->name,
        ];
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
