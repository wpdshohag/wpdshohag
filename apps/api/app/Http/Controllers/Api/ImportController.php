<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\DomainRuleException;
use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\Product;
use App\Models\Supplier;
use App\Services\RecordService;
use App\Support\Phone;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;

/**
 * Takes rows that the browser read from a spreadsheet. A row that is already saved is skipped, so sending the
 * same list again after a lost connection adds nothing twice. With "check" nothing is written.
 */
class ImportController extends Controller
{
    public function __construct(private RecordService $records) {}

    public function __invoke(Request $request)
    {
        $data = $request->validate([
            'kind' => ['required', 'in:products,customers,suppliers'],
            'check' => ['required', 'boolean'],
            'rows' => ['required', 'array', 'min:1', 'max:200'],
            'rows.*' => ['array'],
        ]);
        $kind = $data['kind'];
        $model = $kind === 'customers' ? Customer::class : Supplier::class;
        $rules = $kind === 'products' ? CatalogController::createRules() : PartyController::createRules($model);

        $seen = [];
        $results = [];
        foreach (array_values($request->input('rows')) as $row) {
            $row = array_filter(array_intersect_key($row, $rules), fn ($value) => $value !== null && $value !== '');
            if (isset($row['phone'])) {
                $row['phone'] = Phone::normalize((string) $row['phone']) ?? $row['phone'];
            }
            $check = Validator::make($row, $rules);
            if ($check->fails()) {
                $results[] = ['status' => 'error', 'fields' => array_keys($check->errors()->messages())];

                continue;
            }
            $key = $this->key($row);
            if (isset($seen[$key]) || $this->saved($kind, $model, $row)) {
                $results[] = ['status' => 'exists'];

                continue;
            }
            $seen[$key] = true;
            if ($data['check']) {
                $results[] = ['status' => 'ready'];

                continue;
            }
            try {
                $kind === 'products' ? $this->records->product($check->validated()) : $this->records->party($model, $check->validated());
                $results[] = ['status' => 'added'];
            } catch (DomainRuleException $problem) {
                $results[] = ['status' => $problem->errorCode === 'plan_limit' ? 'limit' : 'exists'];
            }
        }

        return $this->data($results);
    }

    private function saved(string $kind, string $model, array $row): bool
    {
        $name = fn ($query) => $query->whereRaw('lower(name) = lower(?)', [trim((string) $row['name'])]);
        if ($kind !== 'products') {
            return isset($row['phone']) ? $model::where('phone', $row['phone'])->exists() : $name($model::query()->whereNull('phone'))->exists();
        }

        return (isset($row['barcode']) && DB::table('product_variants')->where('tenant_id', app(TenantContext::class)->tenant()->id)
            ->where('barcode', $row['barcode'])->whereNull('deleted_at')->exists()) || $name(Product::query())->exists();
    }

    private function key(array $row): string
    {
        return mb_strtolower((string) ($row['phone'] ?? trim((string) $row['name'])));
    }
}
