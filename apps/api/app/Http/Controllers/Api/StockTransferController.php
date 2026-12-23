<?php

namespace App\Http\Controllers\Api;

use App\Enums\Permission;
use App\Http\Controllers\Controller;
use App\Models\StockTransfer;
use App\Services\StockTransferService;
use App\Support\TenantContext;
use Illuminate\Http\Request;

/** Goods sent to, and arrived from, the shop's other branches. */
class StockTransferController extends Controller
{
    public function __construct(private TenantContext $context) {}

    public function index()
    {
        $here = $this->context->branch()->id;
        $page = StockTransfer::with(['from', 'to', 'user:id,name', 'items'])
            ->where(fn ($q) => $q->where('branch_id', $here)->orWhere('to_branch_id', $here))
            ->latest('occurred_at')->orderByDesc('id')->paginate(30);

        return $this->page($page, $this->present(...));
    }

    public function show(StockTransfer $transfer)
    {
        abort_unless($this->context->everyBranch() || in_array($this->context->branch()->id, [$transfer->branch_id, $transfer->to_branch_id], true), 404);

        return $this->data($this->present($transfer) + ['shop' => $this->letterhead($transfer->from)]);
    }

    public function store(Request $request, StockTransferService $transfers)
    {
        $transfer = $transfers->create($request->validate([
            'client_id' => ['required', 'uuid'],
            'to_branch_id' => ['required', 'uuid'],
            'note' => ['nullable', 'string', 'max:255'],
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*.variant_id' => ['required', 'uuid', 'distinct'],
            'items.*.quantity' => ['required', ...self::QUANTITY],
            'items.*.serials' => ['nullable', 'array', 'max:500'],
            'items.*.serials.*' => ['required', 'string', 'max:60'],
        ]));

        return $this->data($this->present($transfer), $transfer->wasRecentlyCreated ? 201 : 200);
    }

    private function present(StockTransfer $transfer): array
    {
        return $transfer->only('id', 'number', 'note', 'occurred_at') + [
            'direction' => $transfer->branch_id === $this->context->branch()->id ? 'out' : 'in',
            'from' => $transfer->from->only('id', 'name'), 'to' => $transfer->to->only('id', 'name'), 'user' => $transfer->user->name,
            'items' => $transfer->items->map(fn ($i) => $i->only('id', 'name', 'unit', 'quantity') + ['serials' => $i->serials ?? []])->all(),
        ] + ($this->context->can(Permission::ViewCost) ? ['value' => $transfer->value] : []);
    }
}
