<?php

use App\Models\PlatformAdmin;
use App\Models\User;
use App\Support\TenantContext;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

pest()->extend(TestCase::class)->use(RefreshDatabase::class)->in('Feature');
pest()->extend(TestCase::class)->in('Concurrency');

/** Makes a shop through the public API and returns a small client for it. */
function shop(array $data = [], ?User $user = null): Shop
{
    static $serial = 10000000;
    $user ??= User::create(['name' => 'Owner', 'phone' => '017'.$serial++, 'password' => 'secret-pass']);
    app('auth')->forgetGuards();
    $id = test()->actingAs($user, 'web')->postJson('/api/v1/shops', $data + ['name' => 'Rahman Store', 'business_type' => 'grocery'])
        ->assertCreated()->json('data.id');

    return new Shop($id, $user);
}

final class Shop
{
    public function __construct(public string $id, public User $user, public ?string $branch = null) {}

    /** The same person in another branch. */
    public function at(string $branchId): self
    {
        return new self($this->id, $this->user, $branchId);
    }

    public function branch(string $name = 'Mirpur'): string
    {
        return $this->post('branches', ['name' => $name])->assertCreated()->json('data.id');
    }

    /** The same shop used by a new employee with the given role. */
    public function as(string $role): self
    {
        static $serial = 20000000;
        $user = User::create(['name' => ucfirst($role), 'phone' => '018'.$serial++, 'password' => 'secret-pass']);
        $this->inside(fn () => DB::table('tenant_user_memberships')->insert([
            'id' => (string) Str::uuid7(), 'tenant_id' => $this->id, 'user_id' => $user->id, 'role' => $role, 'is_active' => true,
        ]));

        return new self($this->id, $user);
    }

    public function call(string $method, string $path, array $data = [])
    {
        // Guards keep the last person between requests of one test. A real request starts clean.
        app('auth')->forgetGuards();

        return test()->actingAs($this->user, 'web')->json($method, "/api/v1/{$path}", $data, ['X-Shop-Id' => $this->id] + ($this->branch ? ['X-Branch-Id' => $this->branch] : []));
    }

    public function get(string $path)
    {
        return $this->call('GET', $path);
    }

    public function post(string $path, array $data = [])
    {
        return $this->call('POST', $path, $data);
    }

    public function product(array $data = []): array
    {
        return $this->post('products', $data + [
            'name' => 'Rice', 'unit' => 'kg', 'sale_price' => '102', 'opening_stock' => '10', 'purchase_cost' => '50',
        ])->assertCreated()->json('data');
    }

    public function customer(array $data = []): array
    {
        return $this->post('customers', $data + ['name' => 'Karim'])->assertCreated()->json('data');
    }

    public function sell(array $product, string $quantity, array $data = [])
    {
        return $this->post('sales', $data + [
            'client_id' => (string) Str::uuid(),
            'items' => [['variant_id' => $product['id'], 'quantity' => $quantity, 'unit_price' => $product['sale_price']]],
        ]);
    }

    public function profit(): array
    {
        $today = now('Asia/Dhaka')->toDateString();

        return $this->get("reports/profit-loss?from={$today}&to={$today}")->assertOk()->json('data.summary');
    }

    public function position(): array
    {
        return $this->get('dashboard')->assertOk()->json('data.position');
    }

    /** Runs a query with this shop's row security applied. */
    public function inside(callable $query): mixed
    {
        DB::select("SELECT set_config('app.tenant_id', ?, false)", [$this->id]);
        try {
            return $query();
        } finally {
            app(TenantContext::class)->leave();
        }
    }

    /** Stock value must equal the ledger, and debits must equal credits. */
    public function assertBooksAgree(): void
    {
        $this->inside(function () {
            DB::statement('SET CONSTRAINTS ALL IMMEDIATE');
            $row = DB::selectOne("SELECT
                (SELECT coalesce(sum(debit - credit), 0) FROM ledger_entries) AS trial,
                (SELECT coalesce(sum(debit - credit), 0) FROM ledger_entries WHERE account = 'inventory') AS ledger_stock,
                (SELECT coalesce(sum(value), 0) FROM inventory) AS stock_value,
                (SELECT coalesce(sum(debit - credit), 0) FROM ledger_entries WHERE account = 'transit') AS on_the_way,
                (SELECT count(*) FROM branches b WHERE (SELECT coalesce(sum(value), 0) FROM inventory WHERE branch_id = b.id) <>
                    (SELECT coalesce(sum(debit - credit), 0) FROM ledger_entries JOIN journal_entries j ON j.id = journal_entry_id WHERE j.branch_id = b.id AND account = 'inventory')) AS wrong_branches,
                (SELECT count(*) FROM inventory i WHERE quantity <> (SELECT coalesce(sum(quantity), 0) FROM stock_movements m WHERE m.variant_id = i.variant_id AND m.branch_id = i.branch_id)) AS mismatched,
                (SELECT coalesce(sum(debit - credit), 0) FROM ledger_entries WHERE account IN ('cash', 'bkash', 'nagad', 'bank')
                    AND journal_entry_id NOT IN (SELECT id FROM journal_entries WHERE type = 'opening')) AS ledger_money,
                (SELECT coalesce(sum(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) FROM payments) AS paid_money");
            expect((float) $row->trial)->toBe(0.0)
                ->and($row->ledger_stock)->toEqual($row->stock_value)
                ->and($row->mismatched)->toBe(0)
                ->and($row->wrong_branches)->toBe(0)
                ->and((float) $row->on_the_way)->toBe(0.0)
                ->and($row->ledger_money)->toEqual($row->paid_money);
            DB::statement('SET CONSTRAINTS ALL DEFERRED');
        });
    }
}

function askToDelete(string $phone, string $password = 'secret-pass')
{
    app('auth')->forgetGuards();

    return test()->postJson('/api/v1/auth/delete', ['phone' => $phone, 'password' => $password]);
}

/** Signs in one of the platform's own staff and returns a caller for the panel's API. */
function platformAdmin(): Closure
{
    static $serial = 1;
    $admin = PlatformAdmin::forceCreate(['name' => 'Staff', 'email' => 'staff'.$serial++.'@example.test', 'password' => 'a-long-password', 'is_active' => true]);

    return fn (string $method, string $path, array $data = []) => test()->actingAs($admin, 'platform')->json($method, "/api/v1/admin/{$path}", $data);
}
