<?php

namespace App\Services\Assistant;

use App\Enums\Permission;
use App\Exceptions\DomainRuleException;
use App\Services\ReportService;
use App\Support\TenantContext;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;

/**
 * Questions about the open shop that have one right answer, read from its own records. The ready-made questions and
 * the assistant both use these, so they can never disagree. Nothing here writes, and phone numbers never leave.
 */
final class ShopFacts
{
    private const ROWS = 30;

    /** A longer look back would let one busy week long ago decide what to buy now. */
    private const PACE_DAYS = 30;

    public function __construct(private TenantContext $context, private ReportService $reports) {}

    /**
     * What can be asked: a description for the model, who may ask, and which inputs it takes.
     *
     * @return array<string, array{description: string, needs: list<Permission>, inputs: list<string>}>
     */
    private static function all(): array
    {
        return [
            'profit_and_sales' => ['description' => 'Sales, discounts, returns, cost of goods, gross profit, expenses and net profit between two dates, and the money received and paid by method. Use it for how much was sold or earned.', 'needs' => [Permission::ViewReports], 'inputs' => ['from', 'to']],
            'daily_sales' => ['description' => 'Net sales and gross profit of every single day between two dates, at most 62 days. Use it to find the best or worst day, or a trend.', 'needs' => [Permission::ViewReports], 'inputs' => ['from', 'to']],
            'money_now' => ['description' => 'What the shop has now: cash, bKash, Nagad and bank, what all customers owe, what is owed to suppliers and for wages, money still with couriers, VAT owed and the value of the stock.', 'needs' => [Permission::ViewReports], 'inputs' => []],
            'top_products' => ['description' => 'The products that sold for the most money between two dates, with quantity and amount.', 'needs' => [Permission::ViewReports], 'inputs' => ['from', 'to']],
            'expenses' => ['description' => 'Expenses by category between two dates.', 'needs' => [Permission::ViewReports], 'inputs' => ['from', 'to']],
            'staff_sales' => ['description' => 'What each employee sold, gave as discount, took back and left on credit between two dates.', 'needs' => [Permission::ViewReports], 'inputs' => ['from', 'to']],
            'customers_owing' => ['description' => 'The customers who owe the most, with the amount, the day they promised to pay and the day they last paid. With search, one customer by name.', 'needs' => [Permission::CollectDue], 'inputs' => ['search']],
            'suppliers_owed' => ['description' => 'The suppliers the shop owes the most.', 'needs' => [Permission::ManagePurchases], 'inputs' => []],
            'stock_running_out' => ['description' => 'Products that will run out within the given days at the pace of the last 30 days, or that are at their minimum. Use it for what to buy. It gives the stock, how many sold in 30 days and how many days the stock lasts.', 'needs' => [], 'inputs' => ['days']],
            'slow_products' => ['description' => 'Products in stock that did not sell once in the given number of days, the most valuable first.', 'needs' => [Permission::ViewCost], 'inputs' => ['days']],
            'expiring_goods' => ['description' => 'Goods that have expired or will expire within the given days.', 'needs' => [], 'inputs' => ['days']],
            'find_product' => ['description' => 'Stock and selling price of products by name.', 'needs' => [], 'inputs' => ['search']],
        ];
    }

    /** @return array<string, array{description: string, needs: list<Permission>, inputs: list<string>}> what this member may ask */
    public function allowed(): array
    {
        return array_filter(self::all(), fn (array $fact) => array_all($fact['needs'], $this->context->can(...)));
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array{input: array<string, mixed>, data: array<mixed>}
     */
    public function read(string $name, array $input): array
    {
        $fact = $this->allowed()[$name] ?? throw new DomainRuleException('forbidden', 'Your role does not allow this.', 403);
        $input = $this->check($fact['inputs'], $input);
        $reports = $this->reports->together(($input['branches'] ?? 'here') === 'all');
        [$from, $to] = [$input['from'] ?? '', $input['to'] ?? ''];

        return ['input' => $input, 'data' => match ($name) {
            'profit_and_sales' => ['summary' => $reports->profitAndLoss($from, $to), 'money' => $reports->moneyFlow($from, $to)],
            'daily_sales' => $reports->daily($from, $to),
            'money_now' => $reports->position(),
            'top_products' => array_map(fn ($row) => array_diff_key((array) $row, ['variant_id' => 0]), $reports->topProducts($from, $to, 15)),
            'expenses' => $reports->expensesByCategory($from, $to),
            'staff_sales' => array_map(fn ($row) => array_diff_key((array) $row, ['user_id' => 0]), $reports->byEmployee($from, $to)),
            'customers_owing' => $this->customers($input['search'] ?? null),
            'suppliers_owed' => $this->suppliers(),
            'stock_running_out' => $this->runningOut($input['days'], $input['branches'] ?? 'here'),
            'slow_products' => $this->slow($input['days'], $input['branches'] ?? 'here'),
            'expiring_goods' => $reports->expiring($input['days'])->orderBy('l.expires_on')->limit(self::ROWS)
                ->selectRaw("trim(p.name || ' ' || coalesce(v.label, '')) AS name, p.unit, l.expires_on::text AS expires_on, l.quantity::text AS quantity")->get()->all(),
            'find_product' => $this->products($input['search'], $input['branches'] ?? 'here'),
        }];
    }

    /** JSON schema of the inputs, for the model. */
    public function schema(array $inputs): array
    {
        $known = [
            'from' => ['type' => 'string', 'description' => 'First day, YYYY-MM-DD'],
            'to' => ['type' => 'string', 'description' => 'Last day, YYYY-MM-DD'],
            'days' => ['type' => 'integer', 'description' => 'Number of days, 1 to 365'],
            'search' => ['type' => 'string', 'description' => 'Part of the name'],
        ];
        $properties = array_intersect_key($known, array_flip($inputs));
        if ($this->context->severalBranches() && $this->context->everyBranch()) {
            $properties['branches'] = ['type' => 'string', 'enum' => ['here', 'all'], 'description' => 'here for the open branch, all for every branch together'];
        }

        // An empty list would be sent as [], which is not an object.
        return ['type' => 'object', 'properties' => $properties ?: (object) [], 'required' => array_values(array_diff($inputs, ['search']))];
    }

    /** The model's input is checked like any other input. */
    private function check(array $inputs, array $input): array
    {
        $rules = [
            'from' => ['required', 'date_format:Y-m-d'],
            'to' => ['required', 'date_format:Y-m-d', 'after_or_equal:from', function ($attribute, $value, $fail) use ($input) {
                if (strtotime((string) $value) - strtotime((string) ($input['from'] ?? '')) > 366 * 86400) {
                    $fail('Choose at most one year.');
                }
            }],
            'days' => ['required', 'integer', 'min:1', 'max:365'],
            'search' => ['nullable', 'string', 'max:100'],
        ];

        return Validator::make($input, array_intersect_key($rules, array_flip($inputs)) + ['branches' => ['nullable', 'in:here,all']])->validate();
    }

    private function customers(?string $search): array
    {
        return DB::table('customers as c')->join('ledger_entries as l', fn ($join) => $join->on('l.customer_id', '=', 'c.id')->where('l.account', 'receivable'))
            ->where('c.tenant_id', $this->context->tenant()->id)->whereNull('c.deleted_at')
            ->when($search, fn ($q) => $q->where('c.name', 'ilike', '%'.addcslashes($search, '%_\\').'%'))
            ->groupBy('c.id', 'c.name', 'c.due_date')->havingRaw('sum(l.debit - l.credit) > 0')->orderByRaw('sum(l.debit - l.credit) DESC')->limit(self::ROWS)
            ->selectRaw("c.name, sum(l.debit - l.credit)::text AS owes, c.due_date::text AS promised,
                (SELECT max(p.occurred_at AT TIME ZONE ?)::date::text FROM payments p WHERE p.tenant_id = c.tenant_id AND p.customer_id = c.id AND p.direction = 'in') AS last_paid", [$this->context->tenant()->timezone])
            ->get()->all();
    }

    private function suppliers(): array
    {
        return DB::table('suppliers as s')->join('ledger_entries as l', fn ($join) => $join->on('l.supplier_id', '=', 's.id')->where('l.account', 'payable'))
            ->where('s.tenant_id', $this->context->tenant()->id)->whereNull('s.deleted_at')
            ->groupBy('s.id', 's.name')->havingRaw('sum(l.credit - l.debit) > 0')->orderByRaw('sum(l.credit - l.debit) DESC')->limit(self::ROWS)
            ->selectRaw('s.name, sum(l.credit - l.debit)::text AS owed')->get()->all();
    }

    private function runningOut(int $days, string $branches): array
    {
        $left = 'floor(greatest(st.quantity, 0) / (sold.quantity / '.self::PACE_DAYS.'))';

        return $this->stocked($branches)
            ->leftJoinSub($this->sold($branches, self::PACE_DAYS), 'sold', 'sold.variant_id', '=', 'v.id')
            ->where(fn ($q) => $q->whereRaw("{$left} <= ?", [$days])->orWhereRaw('v.min_stock > 0 AND st.quantity <= v.min_stock'))
            ->orderByRaw("{$left} NULLS LAST")->orderBy('p.name')->limit(self::ROWS)
            ->selectRaw("trim(p.name || ' ' || coalesce(v.label, '')) AS name, p.unit, st.quantity::text AS stock, coalesce(sold.quantity, 0)::text AS sold_in_30_days, {$left}::int AS days_left")
            ->get()->all();
    }

    private function slow(int $days, string $branches): array
    {
        return $this->stocked($branches)
            ->leftJoinSub($this->sold($branches, $days), 'sold', 'sold.variant_id', '=', 'v.id')->whereNull('sold.variant_id')
            // Goods that only just arrived had no time to sell.
            ->where('v.created_at', '<', now()->subDays($days))
            ->where('st.quantity', '>', 0)->orderByDesc('st.value')->limit(self::ROWS)
            ->selectRaw("trim(p.name || ' ' || coalesce(v.label, '')) AS name, p.unit, st.quantity::text AS stock, st.value::text AS stock_value")
            ->get()->all();
    }

    private function products(?string $search, string $branches): array
    {
        $like = '%'.addcslashes((string) $search, '%_\\').'%';

        return $this->stocked($branches, 'left')
            ->where(fn ($q) => $q->whereRaw("p.name || ' ' || coalesce(v.label, '') ILIKE ?", [$like])->orWhere('p.name_alt', 'ilike', $like))
            ->orderBy('p.name')->limit(self::ROWS)
            ->selectRaw("trim(p.name || ' ' || coalesce(v.label, '')) AS name, p.unit, coalesce(st.quantity, 0)::text AS stock, v.sale_price::text AS sale_price")
            ->get()->all();
    }

    /** Products that are sold now, with their stock in one branch or in all. */
    private function stocked(string $branches, string $join = 'inner')
    {
        $stock = DB::table('inventory')->where('tenant_id', $this->context->tenant()->id)
            ->when($branches === 'here', fn ($q) => $q->where('branch_id', $this->context->branch()->id))
            ->groupBy('variant_id')->selectRaw('variant_id, sum(quantity) AS quantity, sum(value) AS value');

        return DB::table('product_variants as v')->join('products as p', 'p.id', '=', 'v.product_id')->joinSub($stock, 'st', 'st.variant_id', '=', 'v.id', $join)
            ->where('v.tenant_id', $this->context->tenant()->id)->whereNull('v.deleted_at')->whereNull('p.deleted_at')->where('p.is_active', true);
    }

    private function sold(string $branches, int $days)
    {
        return DB::table('sale_items as i')->join('sales as s', 's.id', '=', 'i.sale_id')
            ->where('i.tenant_id', $this->context->tenant()->id)->where('s.status', 'posted')->whereNotNull('i.variant_id')
            ->when($branches === 'here', fn ($q) => $q->where('s.branch_id', $this->context->branch()->id))
            ->where('s.occurred_at', '>=', CarbonImmutable::now()->subDays($days))
            ->groupBy('i.variant_id')->selectRaw('i.variant_id, sum(i.quantity) AS quantity');
    }
}
