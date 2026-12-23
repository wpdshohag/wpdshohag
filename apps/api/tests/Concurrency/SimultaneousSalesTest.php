<?php

use App\Enums\Role;
use App\Exceptions\DomainRuleException;
use App\Models\Tenant;
use App\Services\SaleService;
use App\Support\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** Real parallel processes with their own connections, so row locks are really tested. */
beforeEach(function () {
    $this->artisan('migrate:fresh');
});

/** @return list<string> the outcome of each process */
function inParallel(int $count, Shop $shop, callable $body): array
{
    DB::disconnect();
    $files = $pids = [];
    foreach (range(0, $count - 1) as $i) {
        $files[$i] = tempnam(sys_get_temp_dir(), 'sale');
        if (($pids[$i] = pcntl_fork()) === 0) {
            try {
                auth()->setUser($shop->user);
                app(TenantContext::class)->enter(Tenant::findOrFail($shop->id), Role::Owner);
                $result = app(SaleService::class)->create($body())->id;
            } catch (DomainRuleException $e) {
                $result = $e->errorCode;
            } catch (Throwable $e) {
                $result = 'crash: '.$e->getMessage();
            }
            file_put_contents($files[$i], $result);
            posix_kill(getmypid(), SIGKILL); // Skip the test runner's own shutdown in the child.
        }
    }
    foreach ($pids as $pid) {
        pcntl_waitpid($pid, $status);
    }

    return array_map(fn ($file) => tap(file_get_contents($file), fn () => unlink($file)), $files);
}

function cashSale(array $product, string $quantity, ?string $id = null): array
{
    return [
        'client_id' => $id ?? (string) Str::uuid(),
        'items' => [['variant_id' => $product['id'], 'quantity' => $quantity, 'unit_price' => $product['sale_price']]],
        'payments' => [['method' => 'cash', 'amount' => '1000']],
    ];
}

test('POS-7: when eight cashiers sell the last item at once, one succeeds', function () {
    $shop = shop();
    $product = $shop->product(['opening_stock' => '1']);
    $results = inParallel(8, $shop, fn () => cashSale($product, '1'));

    expect(array_count_values($results)['insufficient_stock'] ?? 0)->toBe(7, implode(', ', $results));
    expect($shop->get('products')->json('data.0.stock'))->toBe('0.000');
});

test('POS-6: the same sale sent eight times at once creates one invoice', function () {
    $shop = shop();
    $product = $shop->product();
    $id = (string) Str::uuid();
    $results = inParallel(8, $shop, fn () => cashSale($product, '2', $id));

    expect(array_unique($results))->toHaveCount(1)->and(Str::isUuid($results[0]))->toBeTrue($results[0]);
    expect($shop->get('products')->json('data.0.stock'))->toBe('8.000')
        ->and($shop->get('sales')->json('meta.total'))->toBe(1);
});
