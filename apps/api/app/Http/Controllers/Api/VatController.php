<?php

namespace App\Http\Controllers\Api;

use App\Enums\Permission;
use App\Exceptions\DomainRuleException;
use App\Http\Controllers\Controller;
use App\Models\ProductVariant;
use App\Models\Sale;
use App\Services\Audit;
use App\Services\VatForms;
use App\Support\TenantContext;
use Illuminate\Http\Request;

/** The government's VAT forms, filled in from the shop's own records. */
class VatController extends Controller
{
    public function __construct(private TenantContext $context, private VatForms $forms) {}

    public function papers(Request $request, Sale $sale)
    {
        return $this->data($this->forms->papers($this->invoiced($request, $sale)));
    }

    /** The buyer's name, address and BIN as they stand on the invoice. The money on it never changes. */
    public function buyer(Request $request, Sale $sale, Audit $audit)
    {
        $sale = $this->invoiced($request, $sale);
        $data = $request->validate([
            'name' => ['nullable', 'string', 'max:120'], 'address' => ['nullable', 'string', 'max:255'], 'vat_number' => ['nullable', 'string', 'max:20'],
            'national_id' => ['nullable', 'string', 'max:20'], 'destination' => ['nullable', 'string', 'max:255'],
        ]);
        if ($data != $sale->vat_buyer) {
            // An ID number does not belong in the activity list.
            $audit->record('sale.vat_buyer', $sale, ['number' => $sale->number, 'name' => $data['name'] ?? null, 'before' => $sale->vat_buyer['name'] ?? null]);
            $sale->update(['vat_buyer' => $data]);
        }

        return $this->data($this->forms->papers($sale));
    }

    public function return(Request $request)
    {
        return $this->data($this->forms->return(...$this->period($request)));
    }

    public function largeBills(Request $request)
    {
        return $this->data($this->forms->largeBills(...$this->period($request)));
    }

    public function registerPages(Request $request)
    {
        return $this->data($this->forms->registerPages(...$this->period($request)));
    }

    public function register(Request $request, string $variant)
    {
        $product = ProductVariant::withTrashed()->with('product')->findOrFail($variant);

        return $this->data(['name' => trim("{$product->product->name} {$product->label}"), 'unit' => $product->product->unit] + $this->forms->register($variant, ...$this->period($request)));
    }

    private function invoiced(Request $request, Sale $sale): Sale
    {
        abort_if(! $this->context->can(Permission::ViewAllSales) && $sale->user_id !== $request->user()->id, 404);
        if (! $sale->vat_invoice_number) {
            throw new DomainRuleException('no_vat_invoice', 'This sale was made before the shop charged VAT, so it has no VAT invoice.', 404);
        }

        return $sale;
    }

    /** @return array{from: string, to: string} */
    private function period(Request $request): array
    {
        return $request->validate([
            'from' => ['required', 'date_format:Y-m-d'],
            'to' => ['required', 'date_format:Y-m-d', 'after_or_equal:from', 'before_or_equal:'.date('Y-m-d', strtotime((string) $request->input('from').' +366 days'))],
        ]);
    }
}
