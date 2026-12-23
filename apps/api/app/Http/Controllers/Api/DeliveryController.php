<?php

namespace App\Http\Controllers\Api;

use App\Enums\PaymentMethod;
use App\Http\Controllers\Controller;
use App\Models\CourierSettlement;
use App\Models\Delivery;
use App\Models\Sale;
use App\Services\DeliveryService;
use App\Support\Phone;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** Parcels sent by courier or the shop's own delivery man, and the money they bring back. */
class DeliveryController extends Controller
{
    public function __construct(private TenantContext $context, private DeliveryService $deliveries) {}

    public function index(Request $request)
    {
        $filters = $request->validate([
            'status' => ['nullable', 'in:packed,sent,delivered,settled,returned,cancelled'],
            'courier' => ['nullable', 'string', 'max:60'],
            'search' => ['nullable', 'string', 'max:100'],
        ]);
        $here = fn () => Delivery::where('branch_id', $this->context->branch()->id);
        $page = $here()->with('sale:id,number,total')
            ->when($filters['status'] ?? null, fn ($q, $status) => $q->where('status', $status))
            ->when($filters['courier'] ?? null, fn ($q, $courier) => $q->where('courier', $courier))
            ->when($filters['search'] ?? null, function ($q, $search) {
                $like = '%'.addcslashes($search, '%_\\').'%';
                $digits = Phone::latinDigits($like);
                $q->where(fn ($q) => $q->where('recipient', 'ilike', $like)->orWhere('phone', 'like', $digits)->orWhere('tracking', 'ilike', $digits)
                    ->orWhereHas('sale', fn ($s) => $s->where('number', 'ilike', $digits)));
            })
            ->latest('created_at')->orderByDesc('id')->paginate(30);

        return $this->page($page, $this->present(...), [
            'counts' => (object) $here()->groupBy('status')->selectRaw('status, count(*) AS count')->pluck('count', 'status')->all(),
            // What each courier still has to hand over.
            'couriers' => $here()->where('status', 'delivered')->groupBy('courier')->orderByRaw('sum(cod_amount) DESC')
                ->selectRaw('courier, count(*) AS deliveries, sum(cod_amount)::text AS amount')->toBase()->get(),
            'names' => $here()->distinct()->orderBy('courier')->pluck('courier'),
        ]);
    }

    public function store(Request $request, Sale $sale)
    {
        $this->normalizePhone($request);

        return $this->data($this->deliveries->create($sale, $request->validate($this->rules('required')))->present(), 201);
    }

    public function update(Request $request, Delivery $delivery)
    {
        $this->normalizePhone($request);

        return $this->data($this->deliveries->update($delivery, $request->validate($this->rules('sometimes')))->present());
    }

    public function move(Request $request, Delivery $delivery)
    {
        $data = $request->validate([
            'to' => ['required', 'in:sent,delivered,undelivered,returned,cancelled'],
            'reason' => ['nullable', 'required_if:to,returned', 'string', 'max:255'],
        ]);

        return $this->data((match ($data['to']) {
            'sent' => $this->deliveries->send($delivery),
            'delivered' => $this->deliveries->deliver($delivery),
            'undelivered' => $this->deliveries->undeliver($delivery),
            'returned' => $this->deliveries->comeBack($delivery, $data['reason']),
            'cancelled' => $this->deliveries->cancel($delivery),
        })->present());
    }

    public function settlements()
    {
        $page = CourierSettlement::with(['user:id,name', 'deliveries.sale:id,number'])->where('branch_id', $this->context->branch()->id)
            ->latest('occurred_at')->orderByDesc('id')->paginate(30);

        return $this->page($page, $this->settlement(...));
    }

    public function settle(Request $request)
    {
        $settlement = $this->deliveries->settle($request->validate([
            'client_id' => ['required', 'uuid'],
            'deliveries' => ['required', 'array', 'min:1', 'max:200'],
            'deliveries.*' => ['required', 'uuid', 'distinct'],
            'charge' => ['required', ...self::MONEY],
            'method' => ['required', Rule::enum(PaymentMethod::class)],
            'reference' => ['nullable', 'string', 'max:60'],
        ]));

        return $this->data($this->settlement($settlement), $settlement->wasRecentlyCreated ? 201 : 200);
    }

    public function reverseSettlement(Request $request, CourierSettlement $settlement)
    {
        $data = $request->validate(['reason' => ['required', 'string', 'max:255']]);

        return $this->data($this->settlement($this->deliveries->reverseSettlement($settlement, $data['reason'])));
    }

    private function rules(string $presence): array
    {
        return [
            'courier' => [$presence, 'string', 'max:60'],
            'tracking' => ['nullable', 'string', 'max:80'],
            'recipient' => [$presence, 'string', 'max:120'],
            'phone' => [$presence, self::phoneRule()],
            'address' => [$presence, 'string', 'max:500'],
            'note' => ['nullable', 'string', 'max:255'],
            'cod_amount' => [$presence, ...self::MONEY],
        ];
    }

    private function present(Delivery $delivery): array
    {
        return $delivery->present() + ['sale' => $delivery->sale->only('number', 'total')];
    }

    private function settlement(CourierSettlement $settlement): array
    {
        return $settlement->only('id', 'number', 'courier', 'gross', 'charge', 'received', 'method', 'reference', 'status', 'occurred_at') + [
            'user' => $settlement->user->name, 'sales' => $settlement->deliveries->map(fn (Delivery $d) => $d->sale->number)->all(),
        ];
    }
}
