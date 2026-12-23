<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ProductVariant;
use App\Models\StockLot;
use App\Services\MoneyService;
use App\Services\ReportService;
use App\Support\TenantContext;
use Illuminate\Http\Request;

/** Goods with an expiry date. */
class StockLotController extends Controller
{
    public function index(Request $request, ReportService $reports)
    {
        $data = $request->validate(['days' => ['nullable', 'integer', 'min:0', 'max:3650']]);
        $page = $reports->expiring((int) ($data['days'] ?? ReportService::EXPIRY_NOTICE_DAYS))
            ->selectRaw("l.id, l.variant_id, trim(p.name || ' ' || coalesce(v.label, '')) AS name, p.unit, l.batch_no, l.expires_on::text AS expires_on, l.quantity::text AS quantity")
            ->orderBy('l.expires_on')->orderBy('l.id')->paginate(50);

        return $this->page($page, fn ($row) => (array) $row, ['today' => $reports->today()]);
    }

    public function forProduct(ProductVariant $variant, TenantContext $context)
    {
        return $this->data(StockLot::where('variant_id', $variant->id)->where('branch_id', $context->branch()->id)->where('quantity', '>', 0)->orderBy('expires_on')->get()->map($this->present(...)));
    }

    public function store(Request $request, ProductVariant $variant, MoneyService $money)
    {
        $data = $request->validate([
            'quantity' => ['required', ...self::QUANTITY],
            'expires_on' => ['required', 'date_format:Y-m-d'],
            'batch_no' => ['nullable', 'string', 'max:60'],
        ]);

        return $this->data($this->present($money->dateStock($variant, (string) $data['quantity'], $data['expires_on'], $data['batch_no'] ?? null)), 201);
    }

    public function undate(StockLot $lot, MoneyService $money)
    {
        $money->undateLot($lot);

        return $this->data(null);
    }

    public function discard(Request $request, StockLot $lot, MoneyService $money)
    {
        $data = $request->validate(['quantity' => ['required', ...self::QUANTITY], 'reason' => ['required', 'string', 'max:255']]);
        $money->discardLot($lot, (string) $data['quantity'], $data['reason']);

        return $this->data(null);
    }

    private function present(StockLot $lot): array
    {
        return $lot->only('id', 'batch_no', 'quantity') + ['expires_on' => $lot->expires_on->toDateString()];
    }
}
