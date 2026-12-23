<?php

namespace App\Console\Commands;

use App\Enums\Role;
use App\Models\Subscription;
use App\Models\Tenant;
use App\Models\User;
use App\Services\ShopBackup;
use App\Services\ShopEraser;
use App\Support\TenantContext;
use Illuminate\Console\Command;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;

/** Proves that this server's PHP and PostgreSQL run the whole product. Everything it writes is rolled back. */
class CheckHost extends Command
{
    protected $signature = 'dokanos:check';

    protected $description = 'Trade for a month in a temporary shop, open every list and report, and roll it all back (test sites only)';

    /** Fits the column, but Phone::normalize() never returns it, so no real account can have it. */
    private const PHONE = '01000000000';

    public function handle(Kernel $kernel): int
    {
        if (app()->isProduction()) {
            $this->error('This command is refused in production.');

            return self::FAILURE;
        }
        DB::beginTransaction();
        try {
            $user = User::create(['name' => 'Host check', 'phone' => self::PHONE, 'password' => Str::random(40)])->fresh();
            app(DemoShop::class)->fill($user);
            $send = function (string $method, string $path, ?string $shop = null, array $body = []) use ($kernel, $user): array {
                Auth::shouldUse('sanctum');
                Auth::guard('sanctum')->setUser($user);
                $request = Request::create("/api/v1/{$path}", $method, $body, server: ['HTTP_ACCEPT' => 'application/json', 'HTTP_X_SHOP_ID' => $shop]);
                $response = $kernel->handle($request);
                if (! $response->isSuccessful()) {
                    throw new RuntimeException("{$method} {$path} answered {$response->getStatusCode()}: ".Str::limit($response->getContent(), 300));
                }

                return json_decode($response->getContent(), true);
            };
            $get = fn (string $path, ?string $shop = null) => $send('GET', $path, $shop);
            $shop = $get('auth/me')['data']['shops'][0]['id'];
            $this->tradeMore($user, $shop, $send);
            $range = 'from='.now('Asia/Dhaka')->subDays(29)->toDateString().'&to='.now('Asia/Dhaka')->toDateString();
            foreach (['shop', 'dashboard', "reports/profit-loss?{$range}", 'categories', 'products?sort=popular', 'expenses', "reports/employees?{$range}", 'employees', 'activity', 'cashbook', 'customers?filter=promised', "reports/vat?{$range}", 'billing', 'notices', 'support', 'branches', 'deliveries', 'settlements', 'payroll', 'attendance', 'attendance/month', 'sellers', "reports/profit-loss?branches=all&{$range}"] as $path) {
                $get($path, $shop);
            }
            foreach ($get('assistant', $shop)['data']['facts'] as $fact) {
                $get("assistant/facts/{$fact}?{$range}&days=30&search=a", $shop);
            }
            foreach (['sales', 'purchases', 'customers', 'suppliers', 'quotes', 'transfers'] as $list) {
                $rows = $get($list, $shop)['data'] ?: throw new RuntimeException("The {$list} list is empty.");
                $get("{$list}/{$rows[0]['id']}", $shop);
            }
            $this->eraseAll($this->bringBack($shop, $get));
        } catch (\Throwable $e) {
            $this->error('Check failed: '.$e->getMessage());

            return self::FAILURE;
        } finally {
            DB::rollBack();
        }
        $this->info('Check passed on PHP '.PHP_VERSION.' and PostgreSQL '.DB::selectOne('SHOW server_version')->server_version.'. Nothing was kept.');

        return self::SUCCESS;
    }

    /** A backup of all this has to come back with the same figures. */
    private function bringBack(string $shop, callable $get): string
    {
        $context = app(TenantContext::class);
        $path = tempnam(sys_get_temp_dir(), 'dokanos-check-');
        try {
            $before = $get('dashboard', $shop)['data']['position'];
            $context->enter(Tenant::findOrFail($shop), Role::Owner);
            app(ShopBackup::class)->write($path);
            $back = app(ShopBackup::class)->restore($path)->id;
            $context->leave();
            if ($get('dashboard', $back)['data']['position'] !== $before) {
                throw new RuntimeException('The restored backup shows other figures.');
            }

            return $back;
        } finally {
            unlink($path);
        }
    }

    /** The database must let one whole shop go, and nothing of it may stay behind. */
    private function eraseAll(string $shop): void
    {
        $tenant = Tenant::findOrFail($shop);
        $tenant->forceFill(['blocked_at' => now()])->save();
        $books = $tenant->allBooks();
        app(ShopEraser::class)->erase($shop, $tenant->name);
        TenantContext::asPlatform(function () use ($books) {
            foreach ($books as $id) {
                TenantContext::within($id, function () use ($id) {
                    foreach ([...ShopBackup::TABLES, ...ShopBackup::LEFT_OUT] as $table) {
                        if (DB::table($table)->where('tenant_id', $id)->exists()) {
                            throw new RuntimeException("Erasing left rows in {$table}.");
                        }
                    }
                });
            }
        });
    }

    /** What the example shop leaves out: a second branch, goods sent by courier and VAT. */
    private function tradeMore(User $user, string $shop, callable $send): void
    {
        // The trial of a shop that opened a month ago is over, and the free plan has one branch.
        $context = app(TenantContext::class);
        TenantContext::identify($user->id);
        $context->enter(Tenant::findOrFail($shop), Role::Owner);
        Subscription::query()->update(['trial_ends_at' => now()->addDay()]);
        $context->leave();

        $id = fn () => (string) Str::uuid();
        $product = $send('GET', 'products?sort=popular', $shop)['data'][0];
        $branch = $send('POST', 'branches', $shop, ['name' => 'Host check'])['data']['id'];
        $send('POST', 'transfers', $shop, ['client_id' => $id(), 'to_branch_id' => $branch, 'items' => [['variant_id' => $product['id'], 'quantity' => '1']]]);

        $customer = $send('POST', 'customers', $shop, ['name' => 'Host check'])['data']['id'];
        $sale = $send('POST', 'sales', $shop, ['client_id' => $id(), 'customer_id' => $customer, 'payments' => [],
            'items' => [['variant_id' => $product['id'], 'quantity' => '1', 'unit_price' => $product['sale_price']]]])['data'];
        $delivery = $send('POST', "sales/{$sale['id']}/delivery", $shop, ['courier' => 'Host check', 'recipient' => 'Host check',
            'phone' => '01700000000', 'address' => 'Host check', 'cod_amount' => $sale['total']])['data']['id'];
        foreach (['sent', 'delivered'] as $step) {
            $send('POST', "deliveries/{$delivery}/move", $shop, ['to' => $step]);
        }
        $send('POST', 'settlements', $shop, ['client_id' => $id(), 'deliveries' => [$delivery], 'charge' => '10', 'method' => 'cash']);

        $send('PATCH', 'shop', $shop, ['vat_rate' => '15']);
        $supplier = $send('POST', 'suppliers', $shop, ['name' => 'Host check', 'vat_number' => '000000000-0000'])['data']['id'];
        $send('POST', 'purchases', $shop, ['client_id' => $id(), 'supplier_id' => $supplier, 'vat' => '15', 'vat_claim' => true, 'vat_invoice_number' => '1',
            'items' => [['variant_id' => $product['id'], 'quantity' => '1', 'unit_cost' => '115']]]);
        $sale = $send('POST', 'sales', $shop, ['client_id' => $id(), 'customer_id' => $customer, 'items' => [['variant_id' => $product['id'], 'quantity' => '1', 'unit_price' => $product['sale_price']]]])['data'];
        $send('GET', "sales/{$sale['id']}/vat", $shop);
        $today = now('Asia/Dhaka')->toDateString();
        foreach (['return', 'large-bills', 'register', "register/{$product['id']}"] as $form) {
            $send('GET', "vat/{$form}?from={$today}&to={$today}", $shop);
        }
        // The balance of each entry is checked at commit, which never comes here.
        DB::statement('SET CONSTRAINTS ALL IMMEDIATE');
    }
}
