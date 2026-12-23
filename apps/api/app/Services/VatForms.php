<?php

namespace App\Services;

use App\Models\Branch;
use App\Models\Customer;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Support\Decimal;
use App\Support\TenantContext;
use Brick\Math\RoundingMode;
use Carbon\CarbonInterface;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * The figures of the government's VAT forms. The names of the forms and the numbers of the notes are those of the
 * National Board of Revenue: 6.3 VAT invoice, 6.7 credit note, 6.2.1 purchase and sales register, 6.10 large bills, 9.1 return.
 */
final class VatForms
{
    /** VAT paid on purchases can be taken back only for goods sold at this rate. */
    public const STANDARD_RATE = 15;

    /** Bills above this go on form 6.10. */
    public const LARGE_BILL = '200000';

    public function __construct(private TenantContext $context, private Documents $documents, private ReportService $reports) {}

    public function applies(): bool
    {
        return $this->context->tenant()->vat_rate !== null;
    }

    public function nextInvoice(CarbonInterface $at): ?string
    {
        return $this->applies() ? $this->serial('63', $at) : null;
    }

    public function nextCreditNote(CarbonInterface $at): string
    {
        return $this->serial('67', $at);
    }

    /** Each place of business has its own numbers, which start again every July. */
    private function serial(string $form, CarbonInterface $at): string
    {
        $day = $at->copy()->setTimezone($this->context->tenant()->timezone);
        $first = $day->month >= 7 ? $day->year : $day->year - 1;
        $year = sprintf('%d-%02d', $first, ($first + 1) % 100);
        $branch = $this->context->branch();
        $mark = $branch->is_main ? '' : 'B'.(1 + Branch::where('is_main', false)->where('id', '<=', $branch->id)->count());

        return $this->documents->nextNumber("vat{$form}:{$year}:{$mark}", $mark ? "{$year}-{$mark}" : $year);
    }

    /** What the invoice says about the buyer unless the shop writes something else. */
    public function buyer(?Customer $customer): ?array
    {
        return $customer && $this->applies() ? $customer->only('name', 'address', 'vat_number', 'national_id') : null;
    }

    /** The VAT invoice of a sale, and the credit notes that followed it. */
    public function papers(Sale $sale): array
    {
        $sale->loadMissing(['branch', 'customer', 'items', 'returns.items']);
        $tenant = $this->context->tenant();
        $delivery = $sale->deliveries()->whereNotIn('status', ['returned', 'cancelled'])->first();
        $items = $sale->items->sortBy('id');
        $buyer = $sale->vat_buyer ?? [];
        $address = $buyer['address'] ?? null;

        $notes = $sale->returns->filter(fn ($r) => $r->credit_note_number)->sortBy('occurred_at')->map(fn ($return) => [
            'number' => $return->credit_note_number, 'issued_at' => $return->occurred_at, 'reason' => $return->reason, 'total' => $return->total, 'vat' => $return->vat,
            'items' => $return->items->map(fn ($back) => $this->noteLine($items->firstWhere('id', $back->sale_item_id), $back->quantity, $back->amount))->values()->all(),
        ])->values()->all();
        if ($sale->credit_note_number) {
            $cancelled = $this->cancellations()->where('o.source_id', $sale->id)->select('r.occurred_at', 'r.memo')->first();
            $notes[] = [
                'number' => $sale->credit_note_number, 'issued_at' => now()->parse($cancelled->occurred_at), 'reason' => $cancelled->memo, 'total' => $sale->total, 'vat' => $sale->vat,
                'items' => $items->map(fn (SaleItem $item) => $this->noteLine($item, $item->quantity, $item->net))->values()->all(),
            ];
        }

        return [
            'number' => $sale->vat_invoice_number, 'issued_at' => $sale->occurred_at, 'sale' => $sale->only('id', 'number'), 'cancelled' => $sale->status === 'reversed',
            'seller' => [
                'name' => $tenant->name, 'vat_number' => $tenant->vat_number, 'address' => $sale->branch->address ?? $tenant->address,
                'signer_name' => $tenant->vat_signer_name, 'signer_title' => $tenant->vat_signer_title,
            ],
            'buyer' => [
                'name' => $buyer['name'] ?? null, 'address' => $address, 'vat_number' => $buyer['vat_number'] ?? null, 'national_id' => $buyer['national_id'] ?? null,
                'destination' => $buyer['destination'] ?? $delivery?->address ?? $address,
            ],
            'items' => $items->map(function (SaleItem $item) {
                $value = Decimal::of($item->net)->minus($item->vat);

                return $item->only('name', 'unit', 'quantity', 'vat', 'vat_rate') + [
                    'unit_price' => (string) $value->dividedBy($item->quantity, 2, RoundingMode::HalfUp), 'value' => (string) $value, 'total' => $item->net,
                ];
            })->values()->all(),
            'value' => (string) Decimal::of($sale->total)->minus($sale->vat), 'vat' => $sale->vat, 'total' => $sale->total,
            'credit_notes' => $notes,
        ];
    }

    private function noteLine(SaleItem $item, string $quantity, string $amount): array
    {
        return $item->only('name', 'unit') + [
            'quantity' => $quantity, 'amount' => $amount, 'unit_price' => (string) Decimal::of($amount)->dividedBy($quantity, 2, RoundingMode::HalfUp),
        ];
    }

    /** The figures for the return (9.1) of one period. The business has one BIN, so all branches are together. */
    public function return(string $from, string $to): array
    {
        [$start, $end] = $this->reports->range($from, $to);
        $within = fn (Builder $query, string $column) => $query->where($column, '>=', $start)->where($column, '<', $end);

        // A sale cancelled in the period it was made in never reaches the return. One cancelled later is a credit note.
        $sold = $within($this->table('sale_items as i')->join('sales as s', 's.id', '=', 'i.sale_id'), 's.occurred_at')
            ->leftJoinSub($this->cancellations()->selectRaw('o.source_id AS sale_id, r.occurred_at'), 'c', 'c.sale_id', '=', 's.id')
            ->where(fn ($q) => $q->whereNull('c.occurred_at')->orWhere('c.occurred_at', '>=', $end));
        $supplies = (clone $sold)->whereNotNull('i.vat_rate')->groupBy('i.vat_rate')->orderByDesc('i.vat_rate')
            ->selectRaw('i.vat_rate AS rate, sum(i.net - i.vat)::text AS value, sum(i.vat)::text AS vat')->get()
            ->map(fn ($row) => ['note' => match (true) {
                Decimal::of($row->rate)->isZero() => 3, Decimal::of($row->rate)->isEqualTo(self::STANDARD_RATE) => 4, default => 8,
            }] + (array) $row)->sortBy('note')->values()->all();

        $purchases = $within($this->table('purchase_items as i')->join('purchases as p', 'p.id', '=', 'i.purchase_id'), 'p.occurred_at')
            ->whereNotNull('i.vat_rate')->groupBy('note')->orderBy('note')
            // 0 stands for goods from a registered supplier whose VAT nobody wrote down.
            ->selectRaw('CASE WHEN i.vat_credit > 0 THEN 14 WHEN i.vat > 0 THEN 21 WHEN i.vat_rate = 0 THEN 12 WHEN p.supplier_vat_number IS NULL THEN 20 ELSE 0 END AS note,
                sum(i.landed_value - i.vat)::text AS value, sum(i.vat)::text AS vat')->get()->map(fn ($row) => (array) $row)->sortBy(fn ($row) => $row['note'] ?: 99)->values()->all();

        $returned = Decimal::money($within($this->table('sale_returns as r'), 'r.occurred_at')->sum('r.vat'));
        $cancelled = Decimal::money($within($this->cancellations(), 'r.occurred_at')->join('sales as s', 's.id', '=', 'o.source_id')->where('s.occurred_at', '<', $start)->sum('s.vat'));
        $sentBack = Decimal::money($within($this->table('purchase_returns as r'), 'r.occurred_at')->sum('r.vat_credit'));

        $output = Decimal::sum(array_column($supplies, 'vat'));
        $credit = Decimal::sum(array_column(array_filter($purchases, fn ($row) => $row['note'] === 14), 'vat'));
        $creditNotes = $returned->plus($cancelled);
        $net = $output->minus($credit)->plus($sentBack)->minus($creditNotes);

        $ledger = fn (callable $limit) => Decimal::money($limit($this->table('ledger_entries as l')->join('journal_entries as j', 'j.id', '=', 'l.journal_entry_id')->where('l.account', 'vat'))
            ->selectRaw('coalesce(sum(l.credit - l.debit), 0)::text AS total')->value('total'));
        $before = $ledger(fn ($q) => $q->where('j.occurred_at', '<', $start));
        $paid = $ledger(fn ($q) => $within($q, 'j.occurred_at')->where('j.type', 'vat_paid'))->negated();
        $surplus = $before->isNegative() ? $before->negated() : Decimal::money(0);

        return [
            'supplies' => $supplies, 'purchases' => $purchases,
            ...array_map(strval(...), [
                'output' => $output, 'credit' => $credit, 'purchase_returns' => $sentBack, 'credit_notes' => $creditNotes,
                'net' => $net, 'surplus' => $surplus, 'payable' => $net->minus($surplus),
                // As the books have it: what was owed when the period began, what was paid in it, and what is owed at its end.
                'owed_before' => $before, 'paid' => $paid, 'owed_after' => $ledger(fn ($q) => $q->where('j.occurred_at', '<', $end)),
            ]),
            'sales_without_vat' => (clone $sold)->whereNull('i.vat_rate')->distinct()->count('s.id'),
        ];
    }

    /** Bills above two lakh taka, for form 6.10. */
    public function largeBills(string $from, string $to): array
    {
        [$start, $end] = $this->reports->range($from, $to);
        $large = fn (string $table) => $this->table("{$table} as d")->where('d.status', 'posted')->where('d.total', '>', self::LARGE_BILL)
            ->where('d.occurred_at', '>=', $start)->where('d.occurred_at', '<', $end)->orderBy('d.occurred_at')->orderBy('d.id');

        return [
            'purchases' => $large('purchases')->leftJoin('suppliers as p', 'p.id', '=', 'd.supplier_id')
                ->selectRaw('d.id, coalesce(d.vat_invoice_number, d.reference, d.number) AS number, coalesce(d.vat_invoice_date, (d.occurred_at AT TIME ZONE ?)::date)::text AS date,
                    d.total::text AS total, p.name, p.address, coalesce(d.supplier_vat_number, p.national_id) AS party_id', [$this->context->tenant()->timezone])->get()->all(),
            'sales' => $large('sales')
                ->selectRaw("d.id, coalesce(d.vat_invoice_number, d.number) AS number, (d.occurred_at AT TIME ZONE ?)::date::text AS date, d.total::text AS total,
                    d.vat_buyer->>'name' AS name, d.vat_buyer->>'address' AS address, coalesce(d.vat_buyer->>'vat_number', d.vat_buyer->>'national_id') AS party_id", [$this->context->tenant()->timezone])->get()->all(),
        ];
    }

    /** Products of the open branch that moved in the period, for choosing a page of the register. */
    public function registerPages(string $from, string $to): array
    {
        [$start, $end] = $this->reports->range($from, $to);

        return $this->table('stock_movements as m')->join('product_variants as v', 'v.id', '=', 'm.variant_id')->join('products as p', 'p.id', '=', 'v.product_id')
            ->where('m.branch_id', $this->context->branch()->id)->where('m.occurred_at', '<', $end)
            ->groupBy('v.id', 'v.label', 'p.name', 'p.unit')->havingRaw('sum(CASE WHEN m.occurred_at >= ? AND m.quantity <> 0 THEN 1 ELSE 0 END) > 0', [$start])->orderBy('p.name')->orderBy('v.label')
            ->selectRaw("v.id, trim(concat(p.name, ' ', v.label)) AS name, p.unit,
                sum(CASE WHEN m.occurred_at < ? THEN m.quantity ELSE 0 END)::text AS opening,
                sum(CASE WHEN m.occurred_at >= ? AND m.quantity > 0 THEN m.quantity ELSE 0 END)::text AS arrived,
                sum(CASE WHEN m.occurred_at >= ? AND m.quantity < 0 THEN -m.quantity ELSE 0 END)::text AS gone, sum(m.quantity)::text AS closing", [$start, $start, $start])
            ->get()->all();
    }

    /**
     * One page of the purchase and sales register (6.2.1): every movement of one product in the open branch.
     * The value of the stock is its cost in the books, so it always agrees with the stock account.
     */
    public function register(string $variantId, string $from, string $to): array
    {
        [$start, $end] = $this->reports->range($from, $to);
        $moves = fn () => $this->table('stock_movements as m')->where('m.branch_id', $this->context->branch()->id)->where('m.variant_id', $variantId);
        $opening = $moves()->where('m.occurred_at', '<', $start)->selectRaw('coalesce(sum(m.quantity), 0)::text AS quantity, coalesce(sum(m.value), 0)::text AS value')->first();
        $rows = $moves()->where('m.occurred_at', '>=', $start)->where('m.occurred_at', '<', $end)->join('journal_entries as j', 'j.id', '=', 'm.journal_entry_id')
            // A cancellation points to the entry of the sale it cancels.
            ->leftJoin('journal_entries as o', 'o.id', '=', 'j.reverses_id')->orderBy('m.occurred_at')->orderBy('m.id')
            ->selectRaw('m.id, m.type, m.quantity::text, m.value::text, m.reason, m.occurred_at, coalesce(j.source_type, o.source_type) AS source, coalesce(j.source_id, o.source_id) AS source_id')->get();

        $of = fn (string $source) => $rows->where('source', $source)->pluck('source_id')->unique()->all();
        $sales = $this->table('sales as s')->whereIn('s.id', $of('Sale'))->join('sale_items as i', 'i.sale_id', '=', 's.id')->where('i.variant_id', $variantId)->groupBy('s.id')
            ->selectRaw('s.id, s.vat_buyer, s.credit_note_number, coalesce(s.vat_invoice_number, s.number) AS number, s.occurred_at, sum(i.vat)::text AS vat,
                sum(coalesce(i.net, round(i.line_total * s.total / nullif(s.subtotal - s.item_discount, 0), 2), 0) - i.vat)::text AS value')->get()->keyBy('id');
        $purchases = $this->table('purchases as p')->leftJoin('suppliers as t', 't.id', '=', 'p.supplier_id')->whereIn('p.id', $of('Purchase'))
            ->selectRaw('p.id, coalesce(p.vat_invoice_number, p.reference, p.number) AS number, coalesce(p.vat_invoice_date, (p.occurred_at AT TIME ZONE ?)::date)::text AS date,
                t.name, t.address, coalesce(p.supplier_vat_number, t.national_id) AS party_id', [$this->context->tenant()->timezone])->get()->keyBy('id');
        $notes = $this->table('sale_returns as r')->whereIn('r.id', $of('SaleReturn'))->selectRaw('r.id, coalesce(r.credit_note_number, r.number) AS number')->pluck('number', 'id');
        $sentBack = $this->table('purchase_returns as r')->whereIn('r.id', $of('PurchaseReturn'))->pluck('number', 'id');

        $quantity = Decimal::of($opening->quantity);
        $value = Decimal::of($opening->value);
        $lines = [];
        foreach ($rows as $row) {
            $moved = Decimal::of($row->quantity);
            $before = ['opening_quantity' => (string) $quantity, 'opening_value' => (string) $value];
            $quantity = $quantity->plus($moved);
            $value = $value->plus($row->value);
            $sale = $row->source === 'Sale' ? $sales[$row->source_id] ?? null : null;
            $purchase = $row->type === 'purchase' ? $purchases[$row->source_id] ?? null : null;
            $buyer = json_decode($sale?->vat_buyer ?? 'null', true) ?? [];
            $out = $moved->isNegative();
            $lines[] = ['id' => $row->id, 'type' => $row->type, 'at' => now()->parse($row->occurred_at), 'reason' => $row->type === 'sale' ? null : $row->reason] + $before + [
                'in_quantity' => $out ? null : (string) $moved, 'in_value' => $out ? null : $row->value,
                'seller' => $purchase ? ['name' => $purchase->name, 'address' => $purchase->address, 'party_id' => $purchase->party_id] : null,
                'bill' => $purchase ? ['number' => $purchase->number, 'date' => $purchase->date] : null,
                'out_quantity' => $out ? (string) $moved->negated() : null,
                'out_value' => $row->type === 'sale' ? $sale?->value : null, 'vat' => $row->type === 'sale' ? $sale?->vat : null,
                'buyer' => $row->type === 'sale' ? ['name' => $buyer['name'] ?? null, 'address' => $buyer['address'] ?? null, 'party_id' => $buyer['vat_number'] ?? $buyer['national_id'] ?? null] : null,
                'invoice' => $row->type === 'sale' && $sale ? ['number' => $sale->number, 'at' => now()->parse($sale->occurred_at)] : null,
                'note' => match ($row->type) {
                    'sale_reversal' => $sale?->credit_note_number, 'sale_return' => $notes[$row->source_id] ?? null, 'purchase_return' => $sentBack[$row->source_id] ?? null, default => null
                },
                'closing_quantity' => (string) $quantity, 'closing_value' => (string) $value,
            ];
        }

        return ['opening' => $opening, 'rows' => $lines, 'closing' => ['quantity' => (string) $quantity, 'value' => (string) $value]];
    }

    private function table(string $table): Builder
    {
        return DB::table($table)->where(last(explode(' as ', $table)).'.tenant_id', $this->context->tenant()->id);
    }

    /** Cancelled sales: r is the entry that cancels, o the entry of the sale. */
    private function cancellations(): Builder
    {
        return $this->table('journal_entries as r')->where('r.type', 'sale_reversal')->join('journal_entries as o', 'o.id', '=', 'r.reverses_id')->where('o.source_type', 'Sale');
    }
}
