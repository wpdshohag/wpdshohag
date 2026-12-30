<?php

namespace App\Http\Controllers\Api;

use App\Enums\Permission;
use App\Http\Controllers\Controller;
use App\Models\Sale;
use App\Services\ReportService;
use App\Support\TenantContext;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;

class ReportController extends Controller
{
    public function __construct(private ReportService $reports, private TenantContext $context) {}

    public function dashboard(Request $request)
    {
        $here = $this->scope($request);
        $today = $this->reports->today();
        $data = ['date' => $today, 'low_stock' => $this->reports->lowStockCount(), 'expiring' => $this->reports->expiringCount()];

        if ($this->context->can(Permission::CollectDue)) {
            $data['promised_today'] = $this->reports->promisedCount();
        }
        if ($this->context->can(Permission::ReverseSale)) {
            $data['to_review'] = Sale::whereNotNull('flags')->whereNull('reviewed_at')->when($here, fn ($q, $id) => $q->where('branch_id', $id))->count();
        }
        if ($this->context->can(Permission::Sell)) {
            [$start, $end] = $this->reports->range($today, $today);
            $mine = ! $this->context->can(Permission::ViewAllSales);
            $sales = fn () => Sale::query()->when($here, fn ($q, $id) => $q->where('branch_id', $id))->when($mine, fn ($q) => $q->where('user_id', $request->user()->id));
            $data['sales_count'] = $sales()->where('status', 'posted')->where('occurred_at', '>=', $start)->where('occurred_at', '<', $end)->count();
            $data['recent'] = $sales()->with(['customer:id,name', 'items:id,sale_id,name'])->latest('occurred_at')->orderByDesc('id')->limit(6)->get()
                ->map(fn (Sale $s) => $s->only('id', 'number', 'status', 'total', 'due', 'occurred_at') + ['customer' => $s->customer?->name, 'products' => $s->items->pluck('name')->all()]);
        }
        if ($this->context->can(Permission::ViewReports)) {
            $data += [
                'today' => $this->reports->profitAndLoss($today, $today),
                'position' => $this->reports->position(),
                'money_flow' => $this->reports->moneyFlow($today, $today),
                'daily' => $this->reports->daily(CarbonImmutable::parse($today)->subDays(13)->toDateString(), $today),
                'top_products' => $this->reports->topProducts(CarbonImmutable::parse($today)->subDays(29)->toDateString(), $today),
            ];
        }

        return $this->data($data);
    }

    public function employees(Request $request)
    {
        $data = $this->period($request);

        return $this->data($this->reports->byEmployee($data['from'], $data['to']));
    }

    public function vat(Request $request)
    {
        $data = $this->period($request);

        return $this->data(['months' => $this->reports->vatByMonth($data['from'], $data['to']), 'owed' => $this->reports->position()['vat_owed']]);
    }

    public function profitLoss(Request $request)
    {
        $data = $this->period($request);

        return $this->data([
            'summary' => $this->reports->profitAndLoss($data['from'], $data['to']),
            'expenses' => $this->reports->expensesByCategory($data['from'], $data['to']),
            'money_flow' => $this->reports->moneyFlow($data['from'], $data['to']),
            'top_products' => $this->reports->topProducts($data['from'], $data['to'], 10),
            'daily' => $this->reports->daily($data['from'], $data['to']),
        ]);
    }

    /** Switches the reports to all branches when asked. Returns the one branch to show, or null for all. */
    private function scope(Request $request): ?string
    {
        $together = $request->validate(['branches' => ['nullable', 'in:here,all']])['branches'] ?? 'here';
        $this->reports = $this->reports->together($together === 'all');

        return $together === 'all' ? null : $this->context->branch()->id;
    }

    /** @return array{from: string, to: string} */
    private function period(Request $request): array
    {
        $this->scope($request);

        return $request->validate([
            'from' => ['required', 'date_format:Y-m-d'],
            'to' => ['required', 'date_format:Y-m-d', 'after_or_equal:from', function ($attribute, $value, $fail) use ($request) {
                if (strtotime($value) - strtotime((string) $request->input('from')) > 366 * 86400) {
                    $fail('Choose at most one year.');
                }
            }],
        ]);
    }
}
