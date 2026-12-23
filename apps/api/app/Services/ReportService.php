<?php

namespace App\Services;

use App\Enums\Account;
use App\Exceptions\DomainRuleException;
use App\Support\Decimal;
use App\Support\TenantContext;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/** Every figure is read from posted ledger lines, so screens and reports always agree. */
final class ReportService
{
    private const MONEY_ACCOUNTS = ['cash', 'bkash', 'nagad', 'bank'];

    /** The money was already there, or only went to the shop's own other branch. */
    private const NOT_FLOW = ['opening', 'cash_sent', 'cash_arrived'];

    public const EXPIRY_NOTICE_DAYS = 30;

    private bool $together = false;

    public function __construct(private TenantContext $context) {}

    /** The same reports for all branches together. Without it they show the open branch. */
    public function together(bool $together = true): self
    {
        if ($together && ! $this->context->everyBranch()) {
            throw new DomainRuleException('forbidden', 'You can see your own branch only.', 403);
        }
        $copy = clone $this;
        $copy->together = $together;

        return $copy;
    }

    /** The branch the figures are limited to, or null for the whole shop. */
    private function branch(): ?string
    {
        return $this->together || ! $this->context->severalBranches() ? null : $this->context->branch()->id;
    }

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
        $returns = $get(Account::SalesReturn);
        $netSales = $sales->minus($discount)->minus($returns);
        $cost = $get(Account::CostOfGoods);
        $gross = $netSales->minus($cost);
        $expenses = $get(Account::Expense);
        $stockLoss = $get(Account::StockLoss);
        $cashDifference = $get(Account::CashDifference);

        return array_map(strval(...), [
            'sales' => $sales,
            'discounts' => $discount,
            'returns' => $returns,
            'net_sales' => $netSales,
            'cost_of_goods' => $cost,
            'gross_profit' => $gross,
            'expenses' => $expenses,
            'stock_loss' => $stockLoss,
            'cash_difference' => $cashDifference,
            'net_profit' => $gross->minus($expenses)->minus($stockLoss)->minus($cashDifference),
            // Amounts typed without a product. Their cost is unknown, so profit looks higher by that cost.
            'uncosted_sales' => $this->uncostedSales($from, $to),
        ]);
    }

    /** Current balances: what the shop holds, is owed and owes. */
    public function position(): array
    {
        // Goods and the cash box are in a branch. Mobile and bank accounts, dues and debts belong to the whole shop.
        $sum = $this->accountTotals(wholeShop: true);
        $here = $this->accountTotals();
        $money = array_map(fn ($account) => (string) Decimal::money(($account === 'cash' ? $here : $sum)[$account] ?? 0), array_combine(self::MONEY_ACCOUNTS, self::MONEY_ACCOUNTS));

        return [
            'money' => $money,
            // Advances are shown apart: they must not hide what other customers owe.
            'receivable' => $this->partyTotal('customer_id', Account::Receivable, 'debit - credit'),
            'payable' => $this->partyTotal('supplier_id', Account::Payable, 'credit - debit'),
            'vat_owed' => (string) Decimal::money($sum[Account::Vat->value] ?? 0)->negated(),
            'with_couriers' => (string) Decimal::money($sum[Account::Courier->value] ?? 0),
            'wages_owed' => (string) Decimal::money($sum[Account::Wages->value] ?? 0)->negated(),
            'stock_value' => (string) Decimal::money($here[Account::Inventory->value] ?? 0),
        ];
    }

    /** One row per day, including days without sales. */
    public function daily(string $from, string $to): array
    {
        [$start, $end] = $this->range($from, $to);
        $rows = $this->lines()
            ->whereBetween('j.occurred_at', [$start, $end->subMicrosecond()])
            ->selectRaw("to_char(j.occurred_at AT TIME ZONE ?, 'YYYY-MM-DD') AS day", [$this->context->tenant()->timezone])
            ->selectRaw("sum(CASE WHEN l.account IN ('sales', 'sales_discount', 'sales_return') THEN l.credit - l.debit ELSE 0 END) AS net_sales")
            ->selectRaw("sum(CASE WHEN l.account IN ('sales', 'sales_discount', 'sales_return', 'cogs') THEN l.credit - l.debit ELSE 0 END) AS gross_profit")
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

        $returned = DB::table('sale_return_items')->where('tenant_id', $this->context->tenant()->id)
            ->groupBy('sale_item_id')->selectRaw('sale_item_id, sum(quantity) AS quantity');

        return DB::table('sale_items as i')->join('sales as s', 's.id', '=', 'i.sale_id')
            ->leftJoinSub($returned, 'r', 'r.sale_item_id', '=', 'i.id')
            ->where('i.tenant_id', $this->context->tenant()->id)->where('s.status', 'posted')->whereNotNull('i.variant_id')
            ->when($this->branch(), fn ($q, $id) => $q->where('s.branch_id', $id))
            ->whereRaw('i.quantity > coalesce(r.quantity, 0)')
            ->where('s.occurred_at', '>=', $start)->where('s.occurred_at', '<', $end)
            ->groupBy('i.variant_id', 'i.unit')->orderByRaw('sum(i.line_total * (1 - coalesce(r.quantity, 0) / i.quantity)) DESC')->limit($limit)
            ->selectRaw('i.variant_id, max(i.name) AS name, i.unit, sum(i.quantity - coalesce(r.quantity, 0))::text AS quantity,
                round(sum(i.line_total * (1 - coalesce(r.quantity, 0) / i.quantity)), 2)::text AS amount')
            ->get()->all();
    }

    /** How many times each product was sold in the last days, for ordering lists. */
    public function saleCounts(int $days): Builder
    {
        return DB::table('sale_items as i')->join('sales as s', 's.id', '=', 'i.sale_id')
            ->where('i.tenant_id', $this->context->tenant()->id)->where('s.status', 'posted')
            ->where('s.occurred_at', '>=', now()->subDays($days))
            ->whereNotNull('i.variant_id')->groupBy('i.variant_id')->selectRaw('i.variant_id, count(*) AS times');
    }

    /** Money received and paid out by method. */
    public function moneyFlow(string $from, string $to): array
    {
        [$start, $end] = $this->range($from, $to);
        $rows = $this->lines()->whereIn('l.account', self::MONEY_ACCOUNTS)->whereNotIn('j.type', self::NOT_FLOW)
            ->where('j.occurred_at', '>=', $start)->where('j.occurred_at', '<', $end)
            ->groupBy('l.account')->selectRaw('l.account, sum(l.debit)::text AS received, sum(l.credit)::text AS paid')
            ->get()->keyBy('account');

        return array_map(fn ($method) => [
            'method' => $method,
            'received' => $rows[$method]->received ?? '0.00',
            'paid' => $rows[$method]->paid ?? '0.00',
        ], self::MONEY_ACCOUNTS);
    }

    /** VAT by month: taken with sales, given back with returns, taken back on purchases, paid to the government. */
    public function vatByMonth(string $from, string $to): array
    {
        [$start, $end] = $this->range($from, $to);

        // VAT is owed by the business, not by one branch.
        return $this->lines(wholeShop: true)->where('l.account', Account::Vat->value)
            ->where('j.occurred_at', '>=', $start)->where('j.occurred_at', '<', $end)
            ->selectRaw("to_char(j.occurred_at AT TIME ZONE ?, 'YYYY-MM') AS month", [$this->context->tenant()->timezone])
            ->selectRaw("sum(CASE WHEN j.type = 'sale' THEN l.credit - l.debit ELSE 0.00 END)::text AS collected")
            ->selectRaw("sum(CASE WHEN j.type IN ('sale_return', 'sale_reversal') THEN l.debit - l.credit ELSE 0.00 END)::text AS returned")
            ->selectRaw("sum(CASE WHEN j.type IN ('purchase', 'purchase_return') THEN l.debit - l.credit ELSE 0.00 END)::text AS credited")
            ->selectRaw("sum(CASE WHEN j.type = 'vat_paid' THEN l.debit ELSE 0.00 END)::text AS paid")
            ->groupBy('month')->orderBy('month')->get()->all();
    }

    public function expensesByCategory(string $from, string $to): array
    {
        [$start, $end] = $this->range($from, $to);

        $within = fn (string $table) => DB::table($table)->where('tenant_id', $this->context->tenant()->id)->where('status', 'posted')
            ->when($this->branch(), fn ($q, $id) => $q->where('branch_id', $id))
            ->where('occurred_at', '>=', $start)->where('occurred_at', '<', $end);
        $paid = $within('expenses')->select('category', 'amount');
        // Wages count when they are earned, not when they are handed over.
        $earned = $within('pay_entries')->where('kind', '<>', 'payment')
            ->selectRaw("'salary' AS category, CASE WHEN kind = 'deduction' THEN -amount ELSE amount END AS amount");

        return DB::query()->fromSub($paid->unionAll($earned), 'spent')->groupBy('category')->orderByRaw('sum(amount) DESC')
            ->selectRaw('category, sum(amount)::text AS amount')->get()->all();
    }

    /** What each person sold, gave away as discount, took back and left on credit. */
    public function byEmployee(string $from, string $to): array
    {
        [$start, $end] = $this->range($from, $to);
        $within = fn ($query, string $table) => $query->where("{$table}.tenant_id", $this->context->tenant()->id)
            ->when($this->branch(), fn ($q, $id) => $q->where("{$table}.branch_id", $id))
            ->where("{$table}.occurred_at", '>=', $start)->where("{$table}.occurred_at", '<', $end);
        $returned = $within(DB::table('sale_returns')->join('sales', 'sales.id', '=', 'sale_returns.sale_id'), 'sale_returns')
            ->groupBy('sales.user_id')->selectRaw('sales.user_id, sum(sale_returns.total) AS amount');

        return $within(DB::table('sales'), 'sales')->where('sales.status', 'posted')
            ->join('users', 'users.id', '=', 'sales.user_id')->leftJoinSub($returned, 'r', 'r.user_id', '=', 'sales.user_id')
            ->groupBy('sales.user_id', 'users.name', 'r.amount')->orderByRaw('sum(sales.total) DESC')
            ->selectRaw('sales.user_id, users.name, count(*) AS sales, sum(sales.total)::text AS total, sum(sales.due)::text AS due,
                sum(sales.item_discount + sales.invoice_discount)::text AS discount, coalesce(r.amount, 0)::text AS returned')
            ->get()->all();
    }

    /** One day of one money account: what it started with, each movement, and what it ended with. */
    public function moneyDay(string $account, string $date): array
    {
        [$start, $end] = $this->range($date, $date);
        $lines = fn () => $this->lines(wholeShop: $account !== 'cash')->where('l.account', $account);
        $opening = Decimal::money($lines()->where('j.occurred_at', '<', $start)->selectRaw('coalesce(sum(l.debit - l.credit), 0)::text AS total')->value('total'));
        $rows = $lines()->where('j.occurred_at', '>=', $start)->where('j.occurred_at', '<', $end)
            ->join('users as u', 'u.id', '=', 'j.user_id')->leftJoin('sales as s', 's.id', '=', 'j.source_id')
            ->leftJoin('expenses as e', 'e.id', '=', 'j.source_id')->leftJoin('customers as c', 'c.id', '=', 'j.source_id')
            ->leftJoin('suppliers as p', 'p.id', '=', 'j.source_id')
            ->groupBy('j.id', 'j.type', 'j.memo', 'j.occurred_at', 'u.name', 's.id', 's.number', 'e.category', 'c.name', 'p.name')
            ->orderByDesc('j.occurred_at')->orderByDesc('j.id')
            ->selectRaw('j.id, j.type, j.memo, j.occurred_at, u.name AS user_name, s.id AS sale_id, s.number, e.category,
                coalesce(c.name, p.name) AS party, sum(l.debit)::text AS received, sum(l.credit)::text AS paid')->get();
        $received = Decimal::sum($rows->pluck('received'));
        $paid = Decimal::sum($rows->pluck('paid'));

        return [
            'opening' => (string) $opening, 'received' => (string) $received, 'paid' => (string) $paid,
            'closing' => (string) $opening->plus($received)->minus($paid),
            'rows' => $rows->map(fn ($row) => ['occurred_at' => CarbonImmutable::parse($row->occurred_at)->toJSON()] + (array) $row)->all(),
        ];
    }

    private function uncostedSales(string $from, string $to): string
    {
        [$start, $end] = $this->range($from, $to);
        $tenant = $this->context->tenant()->id;
        $sold = DB::table('sale_items as i')->join('sales as s', 's.id', '=', 'i.sale_id')
            ->where('i.tenant_id', $tenant)->where('s.status', 'posted')->whereNull('i.variant_id')
            ->when($this->branch(), fn ($q, $id) => $q->where('s.branch_id', $id))
            ->where('s.occurred_at', '>=', $start)->where('s.occurred_at', '<', $end)
            ->selectRaw('coalesce(sum(i.line_total), 0)::text AS total')->value('total');
        $returned = DB::table('sale_return_items as r')->join('sale_items as i', 'i.id', '=', 'r.sale_item_id')
            ->join('sale_returns as d', 'd.id', '=', 'r.sale_return_id')->where('r.tenant_id', $tenant)->whereNull('i.variant_id')
            ->when($this->branch(), fn ($q, $id) => $q->where('d.branch_id', $id))
            ->where('d.occurred_at', '>=', $start)->where('d.occurred_at', '<', $end)
            ->selectRaw('coalesce(sum(r.amount), 0)::text AS total')->value('total');

        return (string) Decimal::money($sold)->minus(Decimal::money($returned));
    }

    /** Customers who said they would pay by today and still owe. */
    public function promisedCount(): int
    {
        $tenant = $this->context->tenant()->id;

        return DB::table('customers as c')->where('c.tenant_id', $tenant)->whereNull('c.deleted_at')->where('c.due_date', '<=', $this->today())
            ->whereRaw("(SELECT coalesce(sum(l.debit - l.credit), 0) FROM ledger_entries l WHERE l.tenant_id = c.tenant_id AND l.customer_id = c.id AND l.account = 'receivable') > 0")
            ->count();
    }

    public function lowStockCount(): int
    {
        return $this->lowStock()->count();
    }

    /** Lots on the shelf that have expired or will within the given days. */
    public function expiring(int $days): Builder
    {
        return DB::table('stock_lots as l')->join('product_variants as v', 'v.id', '=', 'l.variant_id')->join('products as p', 'p.id', '=', 'v.product_id')
            ->where('l.tenant_id', $this->context->tenant()->id)->when($this->branch(), fn ($q, $id) => $q->where('l.branch_id', $id))
            ->where('l.quantity', '>', 0)->where('l.expires_on', '<=', CarbonImmutable::parse($this->today())->addDays($days)->toDateString());
    }

    public function expiringCount(): int
    {
        return $this->expiring(self::EXPIRY_NOTICE_DAYS)->count();
    }

    public function lowStock()
    {
        return DB::table('product_variants as v')
            ->join('products as p', 'p.id', '=', 'v.product_id')
            // A product nobody ever put in a branch is not missing there. In a shop with one place, it is.
            ->join('inventory as s', fn ($join) => $join->on('s.variant_id', '=', 'v.id')->when($this->branch(), fn ($q, $id) => $q->where('s.branch_id', $id)), type: $this->context->severalBranches() ? 'inner' : 'left')
            ->where('v.tenant_id', $this->context->tenant()->id)
            ->whereNull('v.deleted_at')->whereNull('p.deleted_at')->where('p.is_active', true)
            ->where('v.min_stock', '>', 0)->whereRaw('coalesce(s.quantity, 0) <= v.min_stock');
    }

    /** @return array<string, string> debit minus credit per account */
    private function accountTotals(?string $from = null, ?string $to = null, bool $wholeShop = false): array
    {
        $query = $this->lines($wholeShop);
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

    private function lines(bool $wholeShop = false): Builder
    {
        return DB::table('ledger_entries as l')->join('journal_entries as j', 'j.id', '=', 'l.journal_entry_id')
            ->where('l.tenant_id', $this->context->tenant()->id)
            ->when($wholeShop ? null : $this->branch(), fn ($q, $id) => $q->where('j.branch_id', $id));
    }
}
