<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\Audit;
use App\Services\ReportService;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Every record of the shop as a file that Excel opens. The shopkeeper's data is always theirs to take. */
class ExportController extends Controller
{
    public function __invoke(Request $request, TenantContext $context, ReportService $reports, Audit $audit)
    {
        $data = $request->validate([
            'kind' => ['required', 'in:products,customers,suppliers,sales,sale_items,expenses,payments'],
            'from' => ['nullable', 'date_format:Y-m-d', 'required_with:to'],
            'to' => ['nullable', 'date_format:Y-m-d', 'required_with:from', 'after_or_equal:from'],
        ]);
        $zone = $context->tenant()->timezone;
        $time = "to_char(%s AT TIME ZONE '{$zone}', 'YYYY-MM-DD HH24:MI')";
        $balance = fn (string $column, string $account, string $sign) => "(SELECT coalesce(sum({$sign}), 0) FROM ledger_entries l WHERE l.tenant_id = t.tenant_id AND l.{$column} = t.id AND l.account = '{$account}')";

        [$query, $columns, $dated] = match ($data['kind']) {
            'products' => [DB::table('product_variants as t')->join('products as p', 'p.id', '=', 't.product_id')
                ->leftJoin('product_categories as c', 'c.id', '=', 'p.category_id')->leftJoin('inventory as i', 'i.variant_id', '=', 't.id')
                ->whereNull('t.deleted_at')->orderBy('p.name'),
                ['name' => 'p.name', 'size_colour' => 't.label', 'name_alt' => 'p.name_alt', 'category' => 'c.name', 'unit' => 'p.unit', 'barcode' => 't.barcode', 'sale_price' => 't.sale_price', 'stock' => 'coalesce(i.quantity, 0)', 'stock_value' => 'coalesce(i.value, 0)', 'min_stock' => 't.min_stock'], null],
            'customers' => [DB::table('customers as t')->whereNull('t.deleted_at')->orderBy('t.name'),
                ['name' => 't.name', 'phone' => 't.phone', 'address' => 't.address', 'due' => $balance('customer_id', 'receivable', 'debit - credit'), 'credit_limit' => 't.credit_limit', 'due_date' => 't.due_date', 'note' => 't.note'], null],
            'suppliers' => [DB::table('suppliers as t')->whereNull('t.deleted_at')->orderBy('t.name'),
                ['name' => 't.name', 'phone' => 't.phone', 'address' => 't.address', 'payable' => $balance('supplier_id', 'payable', 'credit - debit'), 'note' => 't.note'], null],
            'sales' => [DB::table('sales as t')->leftJoin('customers as c', 'c.id', '=', 't.customer_id')->join('users as u', 'u.id', '=', 't.user_id')->orderBy('t.occurred_at'),
                ['number' => 't.number', 'time' => sprintf($time, 't.occurred_at'), 'status' => 't.status', 'customer' => 'c.name', 'sold_by' => 'u.name', 'subtotal' => 't.subtotal', 'discount' => 't.item_discount + t.invoice_discount', 'total' => 't.total', 'paid' => 't.paid', 'due' => 't.due', 'cost' => 't.cost', 'vat' => 't.vat'], 't.occurred_at'],
            'sale_items' => [DB::table('sale_items as t')->join('sales as s', 's.id', '=', 't.sale_id')->orderBy('s.occurred_at')->orderBy('t.id'),
                ['number' => 's.number', 'time' => sprintf($time, 's.occurred_at'), 'status' => 's.status', 'product' => 't.name', 'quantity' => 't.quantity', 'unit' => 't.unit', 'unit_price' => 't.unit_price', 'discount' => 't.discount', 'total' => 't.line_total', 'cost' => 't.cost'], 's.occurred_at'],
            'expenses' => [DB::table('expenses as t')->join('users as u', 'u.id', '=', 't.user_id')->orderBy('t.occurred_at'),
                ['number' => 't.number', 'time' => sprintf($time, 't.occurred_at'), 'status' => 't.status', 'category' => 't.category', 'amount' => 't.amount', 'method' => 't.method', 'note' => 't.note', 'written_by' => 'u.name'], 't.occurred_at'],
            'payments' => [DB::table('payments as t')->leftJoin('customers as c', 'c.id', '=', 't.customer_id')->leftJoin('suppliers as p', 'p.id', '=', 't.supplier_id')->join('users as u', 'u.id', '=', 't.user_id')->orderBy('t.occurred_at'),
                ['time' => sprintf($time, 't.occurred_at'), 'direction' => 't.direction', 'method' => 't.method', 'amount' => 't.amount', 'reference' => 't.reference', 'party' => 'coalesce(c.name, p.name)', 'written_by' => 'u.name'], 't.occurred_at'],
        };
        $query->where('t.tenant_id', $context->tenant()->id);
        if ($dated && isset($data['from'])) {
            [$start, $end] = $reports->range($data['from'], $data['to']);
            $query->where($dated, '>=', $start)->where($dated, '<', $end);
        }
        $query->selectRaw(implode(', ', array_map(fn ($sql, $name) => "({$sql})::text AS \"{$name}\"", $columns, array_keys($columns))));
        $audit->record('data.exported', null, ['kind' => $data['kind']]);

        // Written to a temporary stream while the shop is still selected: row security ends with the request.
        $file = fopen('php://temp/maxmemory:4194304', 'r+');
        fwrite($file, "\xEF\xBB\xBF");
        fputcsv($file, array_keys($columns), escape: '');
        foreach ($query->cursor() as $row) {
            fputcsv($file, array_map(self::cell(...), (array) $row), escape: '');
        }

        return response()->streamDownload(function () use ($file) {
            rewind($file);
            fpassthru($file);
            fclose($file);
        }, "dokanos-{$data['kind']}-{$reports->today()}.csv", ['Content-Type' => 'text/csv; charset=utf-8']);
    }

    /** A name that starts like a formula would run when the file is opened in a spreadsheet. */
    private static function cell(?string $value): ?string
    {
        return $value !== null && preg_match('/^[=+\-@\t\r]/', $value) && ! is_numeric($value) ? "'{$value}" : $value;
    }
}
