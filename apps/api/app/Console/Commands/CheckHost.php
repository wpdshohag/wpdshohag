<?php

namespace App\Console\Commands;

use App\Models\User;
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
            DB::statement('SET CONSTRAINTS ALL IMMEDIATE');

            $get = function (string $path, ?string $shop = null) use ($kernel, $user): array {
                Auth::shouldUse('sanctum');
                Auth::guard('sanctum')->setUser($user);
                $request = Request::create("/api/v1/{$path}", 'GET', server: ['HTTP_ACCEPT' => 'application/json', 'HTTP_X_SHOP_ID' => $shop]);
                $response = $kernel->handle($request);
                if ($response->getStatusCode() !== 200) {
                    throw new RuntimeException("GET {$path} answered {$response->getStatusCode()}: ".Str::limit($response->getContent(), 300));
                }

                return json_decode($response->getContent(), true);
            };
            $shop = $get('auth/me')['data']['shops'][0]['id'];
            $range = 'from='.now('Asia/Dhaka')->subDays(29)->toDateString().'&to='.now('Asia/Dhaka')->toDateString();
            foreach (['shop', 'dashboard', "reports/profit-loss?{$range}", 'categories', 'products?sort=popular', 'expenses', "reports/employees?{$range}", 'employees', 'activity', 'cashbook', 'customers?filter=promised', "reports/vat?{$range}", 'billing', 'notices', 'support'] as $path) {
                $get($path, $shop);
            }
            foreach (['sales', 'purchases', 'customers', 'suppliers'] as $list) {
                $rows = $get($list, $shop)['data'] ?: throw new RuntimeException("The {$list} list is empty.");
                $get("{$list}/{$rows[0]['id']}", $shop);
            }
        } catch (\Throwable $e) {
            $this->error('Check failed: '.$e->getMessage());

            return self::FAILURE;
        } finally {
            DB::rollBack();
        }
        $this->info('Check passed on PHP '.PHP_VERSION.' and PostgreSQL '.DB::selectOne('SHOW server_version')->server_version.'. Nothing was kept.');

        return self::SUCCESS;
    }
}
