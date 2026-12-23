<?php

namespace App\Http\Controllers\Api;

use App\Enums\Permission;
use App\Http\Controllers\Controller;
use App\Models\ProductVariant;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\Serial;
use App\Services\Serials;
use App\Support\TenantContext;
use Illuminate\Http\Request;

/** Finds one piece by its IMEI or serial number: where it is, who bought it, and until when the warranty runs. */
class SerialController extends Controller
{
    /** The pieces of one product that can be sold now. */
    public function inStock(ProductVariant $variant, TenantContext $context)
    {
        return $this->data(Serial::where('variant_id', $variant->id)->where('branch_id', $context->branch()->id)->where('status', Serials::IN_STOCK)->orderBy('created_at')->orderBy('serial')->limit(200)->pluck('serial'));
    }

    public function find(Request $request, TenantContext $context)
    {
        $data = $request->validate(['serial' => ['required', 'string', 'max:60']]);
        $number = Serials::clean([$data['serial']])[0] ?? '';
        $mine = ! $context->can(Permission::ViewAllSales);

        return $this->data(Serial::with(['variant.product', 'branch:id,name'])->where('serial', $number)->orderBy('id')->get()->map(function (Serial $serial) use ($request, $mine) {
            $items = SaleItem::where('variant_id', $serial->variant_id)->whereJsonContains('serials', $serial->serial)->get();
            $sales = Sale::with('customer:id,name,phone')->whereIn('id', $items->pluck('sale_id'))
                ->when($mine, fn ($q) => $q->where('user_id', $request->user()->id))->latest('occurred_at')->get();

            return $serial->only('id', 'serial', 'status', 'variant_id') + [
                'branch' => $serial->branch->name,
                'name' => trim($serial->variant->product->name.' '.$serial->variant->label),
                'sales' => $sales->map(function (Sale $sale) use ($items, $serial) {
                    $item = $items->firstWhere('sale_id', $sale->id);

                    return $sale->only('id', 'number', 'status', 'occurred_at') + [
                        'customer' => $sale->customer?->only('id', 'name', 'phone'),
                        'warranty_until' => $item->warranty_until?->toDateString(),
                        'with_customer' => $serial->status === Serials::SOLD && $serial->sale_item_id === $item->id,
                    ];
                })->all(),
            ];
        }));
    }
}
