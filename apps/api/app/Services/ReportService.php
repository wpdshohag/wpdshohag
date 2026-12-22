<?php

namespace App\Services;

use App\Enums\Account;
use App\Support\Decimal;
use App\Support\TenantContext;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/** Every figure is read from posted ledger lines, so screens and reports always agree. */
final class ReportService
{
    private const MONEY_ACCOUNTS = ['cash', 'bkash', 'nagad', 'bank'];

    public function __construct(private TenantContext $context) {}

    /** @return array{CarbonImmutable, CarbonImmutable} business-day range, end exclusive */
    public function range(string $from, string $to): array
    {
        $zone = $this->context->tenant()->timezone;

        return [
            CarbonImmutable::parse($from, $zone)->startOfDay()->utc(),
            CarbonImmutable::parse($to, $zone)->startOfDay()->addDay()->utc(),
        ];
    }

    public function today(): string
    {
        return CarbonImmutable::now($this->context->tenant()->timezone)->toDateString();
    }

    public function profitAndLoss(string $from, string $to): array
    {
        $sum = $this->accountTotals($from, $to);
        $get = fn (Account $account) => Decimal::money($sum[$account->value] ?? 0);

        $sales = $get(Account::Sales)->negated();
        $discount = $get(Account::SalesDiscount);
        $netSales = $sales->minus($discount);
        $cost = $get(Account::CostOfGoods);
        $gross = $netSales->minus($cost);
        $expenses = $get(Account::Expense);
        $stockLoss = $get(Account::StockLoss);

        return array_map(strval(...), [
            'sales' => $sales,
            'discounts' => $discount,
            'net_sales' => $netSales,
            'cost_of_goods' => $cost,
            'gross_profit' => $gross,
            'expenses' => $expenses,
            'stock_loss' => $stockLoss,
            'net_profit' => $gross->minus($expenses)->minus($stockLoss),
        ]);
    }

    /** Current balances: what the shop holds, is owed and owes. */
    public function position(): array
    {
        $sum = $this->accountTotals();
        $money = array_map(fn ($account) => (string) Decimal::money($sum[$account] ?? 0), array_combine(self::MONEY_ACCOUNTS, self::MONEY_ACCOUNTS));

        return [
            'money' => $money,
            // Advances are shown apart: they must not hide what other customers owe.
            'receivable' => $this->partyTotal('customer_id', Account::Receivable, 'debit - credit'),
            'payable' => $this->partyTotal('supplier_id', Account::Payable, 'credit - debit'),
            'stock_value' => (string) Decimal::money($sum[Account::Inventory->value] ?? 0),
        ];
    }

    /** One row per day, including days without sales. */
    public function daily(string $from, string $to): array
    {
        [$start, $end] = $this->range($from, $to);
        $rows = $this->lines()
            ->whereBetween('j.occurred_at', [$start, $end->subMicrosecond()])
            ->selectRaw("to_char(j.occurred_at AT TIME ZONE ?, 'YYYY-MM-DD') AS day", [$this->context->tenant()->timezone])
            ->selectRaw("sum(CASE WHEN l.account IN ('sales', 'sales_discount') THEN l.credit - l.debit ELSE 0 END) AS net_sales")
            ->selectRaw("sum(CASE WHEN l.account IN ('sales', 'sales_discount', 'cogs') THEN l.credit - l.debit ELSE 0 END) AS gross_profit")
            ->groupBy('day')->get()->keyBy('day');

        $days = [];
        for ($day = CarbonImmutable::parse($from); $day->lte(CarbonImmutable::parse($to)); $day = $day->addDay()) {
            $key = $day->toDateString();
            $days[] = [
                'date' => $key,
                'net_sales' => (string) Decimal::money($rows[$key]->net_sales ?? 0),
                'gross_profit' => (string) Decimal::money($rows[$key]->gross_profit ?? 0),
            ];
        }

        return $days;
    }

    public function topProducts(string $from, string $to, int $limit = 5): array
    {
        [$start, $end] = $this->range($from, $to);

        return DB::table('sale_items as i')->join('sales as s', 's.id', '=', 'i.sale_id')
            ->where('i.tenant_id', $this->context->tenant()->id)->where('s.status', 'posted')
            ->where('s.occurred_at', '>=', $start)->where('s.occurred_at', '<', $end)
            ->groupBy('i.variant_id', 'i.unit')->orderByRaw('sum(i.line_total) DESC')->limit($limit)
            ->selectRaw('i.variant_id, max(i.name) AS name, i.unit, sum(i.quantity)::text AS quantity, sum(i.line_total)::text AS amount')
            ->get()->all();
    }

    /** How many times each product was sold in the last days, for ordering lists. */
    public function saleCounts(int $days): Builder
    {
        return DB::table('sale_items as i')->join('sales as s', 's.id', '=', 'i.sale_id')
            ->where('i.tenant_id', $this->context->tenant()->id)->where('s.status', 'posted')
            ->where('s.occurred_at', '>=', now()->subDays($days))
            ->groupBy('i.variant_id')->selectRaw('i.variant_id, count(*) AS times');
    }

    /** Money received and paid out by method. */
    public function moneyFlow(string $from, string $to): array
    {
        [$start, $end] = $this->range($from, $to);
        $rows = $this->lines()->whereIn('l.account', self::MONEY_ACCOUNTS)->where('j.type', '<>', 'opening')
            ->where('j.occurred_at', '>=', $start)->where('j.occurred_at', '<', $end)
            ->groupBy('l.account')->selectRaw('l.account, sum(l.debit)::text AS received, sum(l.credit)::text AS paid')
            ->get()->keyBy('account');

        return array_map(fn ($method) => [
            'method' => $method,
            'received' => $rows[$method]->received ?? '0.00',
            'paid' => $rows[$method]->paid ?? '0.00',
        ], self::MONEY_ACCOUNTS);
    }

    public function expensesByCategory(string $from, string $to): array
    {
        [$start, $end] = $this->range($from, $to);

        return DB::table('expenses')->where('tenant_id', $this->context->tenant()->id)->where('status', 'posted')
            ->where('occurred_at', '>=', $start)->where('occurred_at', '<', $end)
            ->groupBy('category')->orderByRaw('sum(amount) DESC')
            ->selectRaw('category, sum(amount)::text AS amount')->get()->all();
    }

    public function lowStockCount(): int
    {
        return $this->lowStock()->count();
    }

    public function lowStock()
    {
        return DB::table('product_variants as v')
            ->join('products as p', 'p.id', '=', 'v.product_id')
            ->leftJoin('inventory as s', fn ($join) => $join->on('s.variant_id', '=', 'v.id')->where('s.branch_id', $this->context->branch()->id))
            ->where('v.tenant_id', $this->context->tenant()->id)
            ->whereNull('v.deleted_at')->whereNull('p.deleted_at')->where('p.is_active', true)
            ->where('v.min_stock', '>', 0)->whereRaw('coalesce(s.quantity, 0) <= v.min_stock');
    }

    /** @return array<string, string> debit minus credit per account */
    private function accountTotals(?string $from = null, ?string $to = null): array
    {
        $query = $this->lines();
        if ($from && $to) {
            [$start, $end] = $this->range($from, $to);
            $query->where('j.occurred_at', '>=', $start)->where('j.occurred_at', '<', $end);
        }

        return $query->groupBy('l.account')->selectRaw('l.account, sum(l.debit - l.credit)::text AS total')->pluck('total', 'account')->all();
    }

    private function partyTotal(string $column, Account $account, string $sign): string
    {
        $balances = DB::table('ledger_entries')->where('tenant_id', $this->context->tenant()->id)
            ->where('account', $account->value)->groupBy($column)->selectRaw("sum({$sign}) AS balance");

        return (string) Decimal::money(DB::query()->fromSub($balances, 'b')->where('balance', '>', 0)->sum('balance'));
    }

    private function lines()
    {
        return DB::table('ledger_entries as l')->join('journal_entries as j', 'j.id', '=', 'l.journal_entry_id')
            ->where('l.tenant_id', $this->context->tenant()->id);
    }
}
