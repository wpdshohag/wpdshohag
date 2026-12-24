<?php

namespace App\Http\Controllers\Api;

use App\Enums\Account;
use App\Enums\PaymentMethod;
use App\Exceptions\DomainRuleException;
use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\PurchaseReturn;
use App\Models\Reminder;
use App\Models\SaleReturn;
use App\Models\Supplier;
use App\Models\TenantModel;
use App\Services\Audit;
use App\Services\DailyNews;
use App\Services\Ledger;
use App\Services\MoneyService;
use App\Services\RecordService;
use App\Services\ReportService;
use App\Support\Decimal;
use App\Support\Phone;
use App\Support\TenantContext;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/** Customers with Baki, and suppliers with payables. Both balances come from the ledger. */
class PartyController extends Controller
{
    public function __construct(private TenantContext $context, private Ledger $ledger, private MoneyService $money, private RecordService $records, private ReportService $reports) {}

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

    public function storeCustomer(Request $request)
    {
        return $this->store($request, Customer::class);
    }

    public function storeSupplier(Request $request)
    {
        return $this->store($request, Supplier::class);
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

    /** Notes that a reminder was opened in WhatsApp or SMS. Khatapati does not send it, so it never says "sent". */
    public function remind(Request $request, Customer $customer)
    {
        $data = $request->validate(['channel' => ['required', 'in:whatsapp,sms,call']]);
        $balance = (string) $this->ledger->customerBalance($customer->id);
        Reminder::create(['customer_id' => $customer->id, 'user_id' => $request->user()->id, 'channel' => $data['channel'], 'balance' => $balance]);
        $customer->update(['last_reminded_at' => now()]);

        return $this->data($this->present($customer, $balance), 201);
    }

    /** Sends the reminder from the server. The answer says what the provider said, not whether the phone got it. */
    public function sendReminder(Customer $customer, DailyNews $news)
    {
        $result = $news->remind($customer);
        if ($result['status'] === 'failed') {
            throw new DomainRuleException('sms_failed', 'The SMS could not be sent.', 422);
        }

        return $this->data(['sms' => $result['status']] + $this->present($customer->fresh(), $result['balance']), 201);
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
            'filter' => ['nullable', 'in:due,promised'],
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
            // Everyone who said they would pay by today and still owes.
            ->when(($filters['filter'] ?? null) === 'promised' && $model === Customer::class, fn ($q) => $q
                ->where('b.balance', '>', 0)->where('customers.due_date', '<=', $this->reports->today()))
            ->when($filters['search'] ?? null, function ($q, $search) use ($table) {
                $like = '%'.addcslashes($search, '%_\\').'%';
                $digits = Phone::latinDigits($like);
                $q->where(fn ($q) => $q->where("{$table}.name", 'ilike', $like)->orWhere("{$table}.phone", 'like', $digits));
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
        $returns = ($party instanceof Customer ? SaleReturn::select(['id', 'number', 'sale_id AS document_id']) : PurchaseReturn::select(['id', 'number', 'purchase_id AS document_id']))
            ->whereIn('id', $page->pluck('source_id')->filter())->get()->keyBy('id');
        $balance = $party instanceof Customer ? $this->ledger->customerBalance($party->id) : $this->ledger->supplierBalance($party->id);

        return $this->page($page, fn ($row) => [
            'id' => $row->id, 'type' => $row->type, 'memo' => $row->memo,
            'occurred_at' => CarbonImmutable::parse($row->occurred_at)->toJSON(),
            'debit' => $row->debit, 'credit' => $row->credit, 'balance' => $row->balance,
            'document' => match (true) {
                isset($numbers[$row->source_id]) => ['id' => $row->source_id, 'number' => $numbers[$row->source_id]],
                isset($returns[$row->source_id]) => ['id' => $returns[$row->source_id]->document_id, 'number' => $returns[$row->source_id]->number],
                default => null,
            },
        ], ['party' => $this->present($party, (string) $balance) + $party->only('national_id')]);
    }

    private function store(Request $request, string $model)
    {
        $this->normalizePhone($request);
        $data = $request->validate(self::createRules($model));
        $party = $this->records->party($model, $data);

        return $this->data($this->present($party->fresh(), (string) Decimal::money($data['opening_balance'] ?? 0)), 201);
    }

    private function update(Request $request, TenantModel $party, Audit $audit)
    {
        $this->normalizePhone($request);
        $data = $request->validate(self::rules('sometimes', $party::class));
        $this->records->assertPhoneFree($party::class, $data['phone'] ?? null, $party->id);
        $party->fill($data);
        $changes = $party->getDirty();
        $party->save();
        if ($changes) {
            $audit->record(strtolower(class_basename($party)).'.updated', $party, $changes + ['name' => $party->name]);
        }
        $balance = $party instanceof Customer ? $this->ledger->customerBalance($party->id) : $this->ledger->supplierBalance($party->id);

        return $this->data($this->present($party, (string) $balance));
    }

    /** Rules for a new customer or supplier, shared with the import. */
    public static function createRules(string $model): array
    {
        return self::rules('required', $model) + ['opening_balance' => ['nullable', ...self::MONEY]];
    }

    private static function rules(string $presence, string $model): array
    {
        return [
            'name' => [$presence, 'string', 'max:120'],
            'phone' => ['nullable', self::phoneRule()],
            'address' => ['nullable', 'string', 'max:255'],
            'note' => ['nullable', 'string', 'max:1000'],
            'vat_number' => ['nullable', 'string', 'max:20'],
            'national_id' => ['nullable', 'string', 'max:20'],
        ] + ($model === Customer::class ? ['credit_limit' => ['nullable', ...self::MONEY], 'due_date' => ['nullable', 'date_format:Y-m-d']] : []);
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
            'due_date' => ['nullable', 'date_format:Y-m-d'],
        ]);
    }

    private function ledgerColumns(string $model): array
    {
        return $model === Customer::class
            ? [Account::Receivable->value, 'customer_id', 'debit - credit']
            : [Account::Payable->value, 'supplier_id', 'credit - debit'];
    }

    private function present(TenantModel $party, string $balance): array
    {
        return $party->only('id', 'name', 'phone', 'address', 'note', 'vat_number')
            + ($party instanceof Customer ? ['credit_limit' => $party->credit_limit, 'due_date' => $party->due_date?->toDateString(), 'last_reminded_at' => $party->last_reminded_at] : [])
            + ['balance' => (string) Decimal::money($balance)];
    }
}
