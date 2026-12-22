<?php

namespace App\Http\Controllers\Api;

use App\Enums\Account;
use App\Enums\PaymentMethod;
use App\Exceptions\DomainRuleException;
use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\Supplier;
use App\Models\TenantModel;
use App\Services\Audit;
use App\Services\Ledger;
use App\Services\MoneyService;
use App\Support\Decimal;
use App\Support\TenantContext;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/** Customers with Baki, and suppliers with payables. Both balances come from the ledger. */
class PartyController extends Controller
{
    public function __construct(private TenantContext $context, private Ledger $ledger, private MoneyService $money) {}

    public function customers(Request $request)
    {
        return $this->listing($request, Customer::class);
    }

    public function suppliers(Request $request)
    {
        return $this->listing($request, Supplier::class);
    }

    public function customer(Request $request, Customer $customer)
    {
        return $this->statement($request, $customer);
    }

    public function supplier(Request $request, Supplier $supplier)
    {
        return $this->statement($request, $supplier);
    }

    public function storeCustomer(Request $request, Audit $audit)
    {
        return $this->store($request, Customer::class, $audit);
    }

    public function storeSupplier(Request $request, Audit $audit)
    {
        return $this->store($request, Supplier::class, $audit);
    }

    public function updateCustomer(Request $request, Customer $customer, Audit $audit)
    {
        return $this->update($request, $customer, $audit);
    }

    public function updateSupplier(Request $request, Supplier $supplier, Audit $audit)
    {
        return $this->update($request, $supplier, $audit);
    }

    public function collect(Request $request, Customer $customer)
    {
        $payment = $this->money->collect($customer, $this->paymentData($request));

        return $this->data(['id' => $payment->id, 'balance' => (string) $this->ledger->customerBalance($customer->id)], 201);
    }

    public function paySupplier(Request $request, Supplier $supplier)
    {
        $payment = $this->money->paySupplier($supplier, $this->paymentData($request));

        return $this->data(['id' => $payment->id, 'balance' => (string) $this->ledger->supplierBalance($supplier->id)], 201);
    }

    private function listing(Request $request, string $model)
    {
        $filters = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'filter' => ['nullable', 'in:due'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:200'],
        ]);
        [$account, $column, $sign] = $this->ledgerColumns($model);
        $table = (new $model)->getTable();
        $balances = DB::table('ledger_entries')->where('tenant_id', $this->context->tenant()->id)->where('account', $account)
            ->whereNotNull($column)->groupBy($column)->selectRaw("{$column} AS party_id, sum({$sign}) AS balance");

        $query = $model::query()->leftJoinSub($balances, 'b', 'b.party_id', '=', "{$table}.id")
            ->select("{$table}.*")->selectRaw('coalesce(b.balance, 0)::text AS balance');
        $totalDue = (string) Decimal::money((clone $query)->where('b.balance', '>', 0)->sum('b.balance'));
        $dueCount = (clone $query)->where('b.balance', '>', 0)->count();

        $page = $query
            ->when(($filters['filter'] ?? null) === 'due', fn ($q) => $q->where('b.balance', '>', 0))
            ->when($filters['search'] ?? null, function ($q, $search) use ($table) {
                $like = '%'.addcslashes($search, '%_\\').'%';
                $q->where(fn ($q) => $q->where("{$table}.name", 'ilike', $like)->orWhere("{$table}.phone", 'like', $like));
            })
            ->orderByRaw('coalesce(b.balance, 0) DESC')->orderBy("{$table}.name")->paginate($filters['per_page'] ?? 30);

        return $this->page($page, fn ($party) => $this->present($party, $party->balance), ['total_due' => $totalDue, 'due_count' => $dueCount]);
    }

    /** Newest first, each row with the balance after it. */
    private function statement(Request $request, TenantModel $party)
    {
        [$account, $column, $sign] = $this->ledgerColumns($party::class);
        $paymentSide = $account === Account::Receivable->value ? 'credit' : 'debit';
        $order = "j.occurred_at, j.id, l.{$paymentSide}, l.id";
        $entries = DB::table('ledger_entries as l')->join('journal_entries as j', 'j.id', '=', 'l.journal_entry_id')
            ->where('l.tenant_id', $this->context->tenant()->id)->where('l.account', $account)->where("l.{$column}", $party->id)
            // Within one document the invoice line comes before its payment line.
            ->selectRaw('row_number() OVER (ORDER BY '.$order.') AS position')
            ->selectRaw("l.id, j.type, j.memo, j.source_id, j.occurred_at, l.debit::text AS debit, l.credit::text AS credit,
                (sum({$sign}) OVER (ORDER BY {$order}))::text AS balance");
        $page = DB::query()->fromSub($entries, 'e')->orderByDesc('position')->paginate(50);

        $numbers = DB::table($party instanceof Customer ? 'sales' : 'purchases')->where('tenant_id', $this->context->tenant()->id)
            ->whereIn('id', $page->pluck('source_id')->filter())->pluck('number', 'id');
        $balance = $party instanceof Customer ? $this->ledger->customerBalance($party->id) : $this->ledger->supplierBalance($party->id);

        return $this->page($page, fn ($row) => [
            'id' => $row->id, 'type' => $row->type, 'memo' => $row->memo,
            'occurred_at' => CarbonImmutable::parse($row->occurred_at)->toJSON(),
            'debit' => $row->debit, 'credit' => $row->credit, 'balance' => $row->balance,
            'document' => isset($numbers[$row->source_id]) ? ['id' => $row->source_id, 'number' => $numbers[$row->source_id]] : null,
        ], ['party' => $this->present($party, (string) $balance)]);
    }

    private function store(Request $request, string $model, Audit $audit)
    {
        $this->normalizePhone($request);
        $data = $request->validate($this->rules('required', $model) + ['opening_balance' => ['nullable', ...self::MONEY]]);
        $this->assertPhoneFree($model, $data['phone'] ?? null);

        $party = DB::transaction(function () use ($model, $data, $audit) {
            $party = $model::create(collect($data)->except('opening_balance')->all());
            $opening = (string) ($data['opening_balance'] ?? 0);
            $party instanceof Customer ? $this->money->openingDue($party, $opening) : $this->money->openingPayable($party, $opening);
            $audit->record(strtolower(class_basename($model)).'.created', $party, ['name' => $party->name, 'opening_balance' => $opening]);

            return $party;
        });

        return $this->data($this->present($party->fresh(), (string) Decimal::money($data['opening_balance'] ?? 0)), 201);
    }

    private function update(Request $request, TenantModel $party, Audit $audit)
    {
        $this->normalizePhone($request);
        $data = $request->validate($this->rules('sometimes', $party::class));
        $this->assertPhoneFree($party::class, $data['phone'] ?? null, $party->id);
        $party->fill($data);
        $changes = $party->getDirty();
        $party->save();
        if ($changes) {
            $audit->record(strtolower(class_basename($party)).'.updated', $party, $changes);
        }
        $balance = $party instanceof Customer ? $this->ledger->customerBalance($party->id) : $this->ledger->supplierBalance($party->id);

        return $this->data($this->present($party, (string) $balance));
    }

    private function rules(string $presence, string $model): array
    {
        return [
            'name' => [$presence, 'string', 'max:120'],
            'phone' => ['nullable', self::phoneRule()],
            'address' => ['nullable', 'string', 'max:255'],
            'note' => ['nullable', 'string', 'max:1000'],
        ] + ($model === Customer::class ? ['credit_limit' => ['nullable', ...self::MONEY]] : []);
    }

    private function paymentData(Request $request): array
    {
        return $request->validate([
            'client_id' => ['required', 'uuid'],
            'amount' => ['required', ...self::MONEY, 'gt:0'],
            'method' => ['required', Rule::enum(PaymentMethod::class)],
            'reference' => ['nullable', 'string', 'max:60'],
            'note' => ['nullable', 'string', 'max:255'],
            'allow_advance' => ['nullable', 'boolean'],
        ]);
    }

    private function assertPhoneFree(string $model, ?string $phone, ?string $exceptId = null): void
    {
        $existing = $phone ? $model::where('phone', $phone)->when($exceptId, fn ($q) => $q->whereKeyNot($exceptId))->first() : null;
        if ($existing) {
            throw new DomainRuleException('party_exists', 'This phone number is already saved.', 409, $existing->only('id', 'name'));
        }
    }

    private function ledgerColumns(string $model): array
    {
        return $model === Customer::class
            ? [Account::Receivable->value, 'customer_id', 'debit - credit']
            : [Account::Payable->value, 'supplier_id', 'credit - debit'];
    }

    private function present(TenantModel $party, string $balance): array
    {
        return $party->only('id', 'name', 'phone', 'address', 'note')
            + ($party instanceof Customer ? $party->only('credit_limit') : [])
            + ['balance' => (string) Decimal::money($balance)];
    }
}
