<?php

namespace App\Http\Controllers\Api;

use App\Enums\PaymentMethod;
use App\Http\Controllers\Controller;
use App\Models\Sale;
use App\Services\InstalmentService;
use App\Services\Ledger;
use App\Support\Decimal;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class InstalmentController extends Controller
{
    public function __construct(private InstalmentService $instalments) {}

    public function index(Request $request)
    {
        $filters = $request->validate(['customer_id' => ['nullable', 'uuid']]);
        $page = $this->instalments->open($filters['customer_id'] ?? null)->paginate(30);

        return $this->page($page, function ($plan) {
            $parts = $this->instalments->parts($plan->sale_id);
            $next = array_values(array_filter($parts, fn ($part) => Decimal::of($part['paid'])->isLessThan($part['amount'])))[0] ?? null;

            return ['occurred_at' => CarbonImmutable::parse($plan->occurred_at)->toJSON(), 'next' => $next, 'schedule' => $parts] + (array) $plan;
        });
    }

    public function collect(Request $request, Sale $sale, Ledger $ledger)
    {
        $payment = $this->instalments->collect($sale->id, $request->validate([
            'client_id' => ['required', 'uuid'],
            'amount' => ['required', ...self::MONEY, 'gt:0'],
            'method' => ['required', Rule::enum(PaymentMethod::class)],
            'reference' => ['nullable', 'string', 'max:60'],
        ]));

        return $this->data(['id' => $payment->id, 'balance' => (string) $ledger->customerBalance($payment->customer_id)], 201);
    }
}
