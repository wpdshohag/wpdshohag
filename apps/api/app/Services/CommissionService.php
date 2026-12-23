<?php

namespace App\Services;

use App\Models\PayEntry;
use App\Models\Worker;
use App\Support\Decimal;
use App\Support\TenantContext;
use Brick\Math\BigDecimal;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * A share of what someone sold, after discounts, returns and VAT. It is always counted from the first sale to the last
 * and compared with what was already written, so a sale returned next month lowers the next commission by itself.
 */
final class CommissionService
{
    public function __construct(private TenantContext $context, private ReportService $reports) {}

    /** Who the sale belongs to: the person chosen at the till, or the one signed in there. */
    public function seller(array $data): ?Worker
    {
        if (array_key_exists('seller_id', $data)) {
            return $data['seller_id'] ? Worker::findOrFail($data['seller_id']) : null;
        }

        return Worker::where('user_id', auth()->id())->where('is_active', true)->first();
    }

    /**
     * Earned and not yet written, per person. Below zero, returns took back more than was sold since.
     *
     * @param  Collection<int, string>  $workerIds
     * @return Collection<string, BigDecimal>
     */
    public function due(Collection $workerIds): Collection
    {
        $earned = $this->sales($workerIds)->selectRaw('s.worker_id, sum(round((s.total - s.vat - coalesce(r.amount, 0)) * s.commission_rate / 100, 2))::text AS amount')->pluck('amount', 'worker_id');
        $written = PayEntry::whereIn('worker_id', $workerIds)->where('kind', 'commission')->where('status', 'posted')->groupBy('worker_id')
            ->selectRaw('worker_id, sum(amount)::text AS amount')->pluck('amount', 'worker_id');

        return $workerIds->mapWithKeys(fn (string $id) => [$id => Decimal::money($earned[$id] ?? 0)->minus(Decimal::money($written[$id] ?? 0))]);
    }

    /**
     * What each person sold in one month, less what came back from those sales.
     *
     * @param  Collection<int, string>  $workerIds
     * @return Collection<string, string>
     */
    public function sold(Collection $workerIds, string $month): Collection
    {
        $first = "{$month}-01";
        [$start, $end] = $this->reports->range($first, date('Y-m-t', strtotime($first)));

        return $this->sales($workerIds)->where('s.occurred_at', '>=', $start)->where('s.occurred_at', '<', $end)
            ->selectRaw('s.worker_id, sum(s.total - s.vat - coalesce(r.amount, 0))::text AS amount')->pluck('amount', 'worker_id');
    }

    private function sales(Collection $workerIds)
    {
        $tenant = $this->context->tenant()->id;
        $returned = DB::table('sale_returns')->where('tenant_id', $tenant)->groupBy('sale_id')->selectRaw('sale_id, sum(total - vat) AS amount');

        return DB::table('sales as s')->leftJoinSub($returned, 'r', 'r.sale_id', '=', 's.id')
            ->where('s.tenant_id', $tenant)->whereIn('s.worker_id', $workerIds)->where('s.status', 'posted')->groupBy('s.worker_id');
    }
}
