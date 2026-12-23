<?php

namespace App\Http\Controllers\Api;

use App\Enums\PaymentMethod;
use App\Http\Controllers\Controller;
use App\Models\Membership;
use App\Models\PayEntry;
use App\Models\Worker;
use App\Services\AttendanceService;
use App\Services\Audit;
use App\Services\CommissionService;
use App\Services\PayrollService;
use App\Services\ReportService;
use App\Support\Decimal;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** The people a shop pays, their salaries, advances and what is still owed to them. */
class PayrollController extends Controller
{
    public function __construct(private TenantContext $context, private PayrollService $payroll, private AttendanceService $attendance, private CommissionService $commission, private Audit $audit) {}

    public function index(Request $request, ReportService $reports)
    {
        $today = $reports->today();
        $month = $request->validate(['month' => ['nullable', 'date_format:Y-m']])['month'] ?? substr($today, 0, 7);
        $workers = $this->payroll->workers()->with('branch:id,name')->orderByDesc('is_active')->orderBy('name')->get();
        $entries = fn () => PayEntry::whereIn('worker_id', $workers->pluck('id'))->where('status', 'posted')->groupBy('worker_id');
        $balances = $entries()->selectRaw('worker_id, '.PayEntry::BALANCE.' AS balance')->pluck('balance', 'worker_id');
        $salaries = $entries()->where('kind', 'salary')->where('month', "{$month}-01")->selectRaw('worker_id, sum(amount)::text AS amount')->pluck('amount', 'worker_id');

        $ids = $workers->pluck('id');
        $days = $this->attendance->month($month, $ids);
        $commissions = $this->commission->due($ids);

        return response()->json([
            'data' => $workers->map(fn (Worker $w) => $this->present($w) + [
                'balance' => (string) Decimal::money($balances[$w->id] ?? 0), 'salary_written' => $salaries[$w->id] ?? null,
                'commission_due' => (string) $commissions[$w->id], 'cut' => (string) $this->attendance->cut($w, $month, $days[$w->id]), 'attendance' => $this->counts($days[$w->id]),
            ]),
            'meta' => ['month' => $month, 'this_month' => substr($today, 0, 7), 'logins' => $this->logins()],
        ]);
    }

    public function show(string $worker, ReportService $reports)
    {
        $worker = $this->find($worker);
        $page = PayEntry::with('user:id,name')->where('worker_id', $worker->id)->latest('occurred_at')->orderByDesc('created_at')->paginate(30);

        $id = collect([$worker->id]);
        $month = substr($reports->today(), 0, 7);

        return $this->page($page, $this->entry(...), [
            'worker' => $this->present($worker->load('branch')) + ['balance' => (string) $this->payroll->balance($worker->id)],
            'month' => ['month' => $month, 'sold' => (string) Decimal::money($this->commission->sold($id, $month)[$worker->id] ?? 0), 'attendance' => $this->counts($this->attendance->month($month, $id)[$worker->id])],
            'commission_due' => (string) $this->commission->due($id)[$worker->id],
            'logins' => $this->logins(),
        ]);
    }

    public function store(Request $request)
    {
        $this->normalizePhone($request);
        $worker = Worker::create($request->validate($this->rules('required')) + ['is_active' => true]);
        $this->audit->record('worker.added', $worker, ['name' => $worker->name, 'monthly_salary' => $worker->monthly_salary]);

        return $this->data($this->present($worker), 201);
    }

    public function update(Request $request, string $worker)
    {
        $worker = $this->find($worker);
        $this->normalizePhone($request);
        $worker->fill($request->validate($this->rules('sometimes', $worker) + ['is_active' => ['sometimes', 'boolean']]));
        $changes = $worker->getDirty();
        $worker->save();
        if ($changes) {
            $this->audit->record('worker.updated', $worker, ['name' => $worker->name] + $changes);
        }

        return $this->data($this->present($worker));
    }

    public function write(Request $request, string $worker)
    {
        $worker = $this->find($worker);
        $entry = $this->payroll->write($worker, $request->validate([
            'client_id' => ['required', 'uuid'],
            'kind' => ['required', 'in:salary,bonus,deduction,payment'],
            'month' => ['nullable', 'required_if:kind,salary', 'date_format:Y-m'],
            'amount' => ['required', ...self::MONEY, 'gt:0'],
            'method' => ['nullable', 'required_if:kind,payment', Rule::enum(PaymentMethod::class)],
            'note' => ['nullable', 'string', 'max:255'],
            'allow_advance' => ['nullable', 'boolean'],
        ]));

        return $this->data($this->entry($entry) + ['balance' => (string) $this->payroll->balance($worker->id)], $entry->wasRecentlyCreated ? 201 : 200);
    }

    public function run(Request $request)
    {
        $data = $request->validate([
            'month' => ['required', 'date_format:Y-m'],
            'people' => ['required', 'array', 'min:1', 'max:200'],
            'people.*.client_id' => ['required', 'uuid', 'distinct'],
            'people.*.worker_id' => ['required', 'uuid'],
            'people.*.kind' => ['nullable', 'in:salary,commission'],
            'people.*.note' => ['nullable', 'string', 'max:255'],
            'people.*.amount' => ['required', ...self::MONEY, 'gt:0'],
        ]);

        return $this->data(['written' => $this->payroll->run($data['month'], $data['people'])], 201);
    }

    public function reverse(Request $request, PayEntry $entry)
    {
        $this->find($entry->worker_id);
        $data = $request->validate(['reason' => ['required', 'string', 'max:200']]);

        return $this->data($this->entry($this->payroll->reverse($entry, $data['reason'])));
    }

    /** @return list<array{id: string, name: string}> */
    private function logins(): array
    {
        return Membership::with('user:id,name')->where('tenant_id', $this->context->tenant()->id)->usable()->get()
            ->map(fn (Membership $m) => $m->user->only('id', 'name'))->sortBy('name')->values()->all();
    }

    private function counts(array $month): array
    {
        return array_diff_key($month, ['days' => 0]);
    }

    private function find(string $id): Worker
    {
        return $this->payroll->workers()->findOrFail($id);
    }

    private function rules(string $presence, ?Worker $worker = null): array
    {
        return [
            'name' => [$presence, 'string', 'max:120'],
            'phone' => ['nullable', self::phoneRule()],
            'job' => ['nullable', 'string', 'max:80'],
            'monthly_salary' => [$presence, ...self::MONEY],
            'joined_on' => ['nullable', 'date_format:Y-m-d'],
            'commission_rate' => ['nullable', ...self::MONEY, 'gt:0', 'max:100'],
            'user_id' => ['nullable', 'uuid', Rule::exists('tenant_user_memberships', 'user_id')->where('tenant_id', $this->context->tenant()->id),
                Rule::unique('workers', 'user_id')->where('tenant_id', $this->context->tenant()->id)->ignore($worker)],
            'branch_id' => [$this->context->everyBranch() ? 'nullable' : $presence, 'uuid', Rule::exists('branches', 'id')->where('tenant_id', $this->context->tenant()->id),
                Rule::when(! $this->context->everyBranch(), Rule::in([$this->context->branch()->id]))],
        ];
    }

    private function present(Worker $worker): array
    {
        return $worker->only('id', 'name', 'phone', 'job', 'monthly_salary', 'commission_rate', 'user_id', 'is_active') + ['joined_on' => $worker->joined_on?->toDateString(), 'branch' => $worker->branch?->only('id', 'name')];
    }

    private function entry(PayEntry $entry): array
    {
        return $entry->only('id', 'number', 'kind', 'amount', 'method', 'note', 'status', 'occurred_at') + ['month' => $entry->month?->format('Y-m'), 'user' => $entry->user->name];
    }
}
