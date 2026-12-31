<?php

use App\Models\User;
use App\Services\AccountEraser;
use Illuminate\Support\Facades\DB;

/** A small picture, made without the GD extension: the server does not need it either. */
function logo_png(int $width = 2, int $height = 2): string
{
    $chunk = fn (string $type, string $data) => pack('N', strlen($data)).$type.$data.pack('N', crc32($type.$data));

    return base64_encode("\x89PNG\r\n\x1a\n".$chunk('IHDR', pack('NNC5', $width, $height, 8, 0, 0, 0, 0)).$chunk('IDAT', gzcompress(str_repeat("\0".str_repeat("\x7f", $width), $height))).$chunk('IEND', ''));
}

function logo_of(Shop $shop): ?string
{
    $shop->user->refresh();

    return collect($shop->get('auth/me')->assertOk()->json('data.shops'))->firstWhere('id', $shop->id)['logo'];
}

test('LOGO-1: the owner sets, replaces and removes the logo, and everyone in the shop sees it', function () {
    $shop = shop();
    expect(logo_of($shop))->toBeNull();
    $shop->get('shop/logo')->assertNotFound();

    $first = $shop->call('PUT', 'shop/logo', ['image' => logo_png()])->assertCreated()->json('data.id');
    $cashier = $shop->as('cashier');
    expect(logo_of($cashier))->toBe($first);
    $cashier->get('shop/logo')->assertOk()->assertJsonPath('data.id', $first)->assertJsonPath('data.image', 'data:image/png;base64,'.logo_png());

    $second = $shop->call('PUT', 'shop/logo', ['image' => logo_png(3)])->assertCreated()->json('data.id');
    expect(logo_of($shop))->toBe($second)->not->toBe($first)
        ->and(DB::table('shop_logos')->pluck('id')->all())->toBe([$second]);

    $shop->call('DELETE', 'shop/logo')->assertNoContent();
    $shop->call('DELETE', 'shop/logo')->assertNoContent();
    expect(logo_of($shop))->toBeNull()->and(DB::table('shop_logos')->count())->toBe(0)
        ->and($shop->inside(fn () => DB::table('audit_logs')->where('action', 'like', 'shop.logo%')->orderBy('id')->pluck('action')->all()))
        ->toBe(['shop.logo_changed', 'shop.logo_changed', 'shop.logo_removed']);
});

test('LOGO-2: only the owner changes it, and no other shop can see or touch it', function () {
    $shop = shop();
    $id = $shop->call('PUT', 'shop/logo', ['image' => logo_png()])->assertCreated()->json('data.id');
    foreach (['manager', 'cashier', 'inventory_manager', 'accountant'] as $role) {
        $shop->as($role)->call('PUT', 'shop/logo', ['image' => logo_png(3)])->assertForbidden();
        $shop->as($role)->call('DELETE', 'shop/logo')->assertForbidden();
    }

    $other = shop();
    $intruder = new Shop($shop->id, $other->user);
    $intruder->get('shop/logo')->assertForbidden();
    $intruder->call('PUT', 'shop/logo', ['image' => logo_png(3)])->assertForbidden();
    $other->get('shop/logo')->assertNotFound();
    $other->call('PUT', 'shop/logo', ['image' => logo_png(3)])->assertCreated();
    $other->call('PATCH', 'shop', ['logo_id' => $id])->assertOk();
    $other->call('DELETE', 'shop/logo')->assertNoContent();
    expect(logo_of($shop))->toBe($id);
});

test('LOGO-3: only a small picture is taken', function (string $image) {
    $shop = shop();
    $shop->call('PUT', 'shop/logo', ['image' => $image])->assertStatus(422);
    expect(logo_of($shop))->toBeNull()->and(DB::table('shop_logos')->count())->toBe(0);
})->with([
    'nothing' => '', 'not base64' => '<svg onload=alert(1)>', 'an SVG' => base64_encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
    'a page' => base64_encode('<html><script>alert(1)</script></html>'), 'a GIF' => base64_encode("GIF89a\1\0\1\0\0\0\0;"),
    'too wide' => fn () => logo_png(1025), 'too heavy' => fn () => base64_encode(base64_decode(logo_png()).random_bytes(300 * 1024)),
]);

test('LOGO-4: the logo stays when the shop starts again and goes when the shop is erased', function () {
    $shop = shop();
    $shop->call('PUT', 'shop/logo', ['image' => logo_png()])->assertCreated();
    $new = new Shop($shop->post('shop/reset', ['password' => 'secret-pass'])->assertOk()->json('data.id'), $shop->user);
    expect(logo_of($new))->not->toBeNull();

    // A change in the open books reaches the closed ones, and leaves no old picture behind.
    $id = $new->call('PUT', 'shop/logo', ['image' => logo_png(3)])->assertCreated()->json('data.id');
    expect(DB::table('tenants')->whereIn('id', [$shop->id, $new->id])->pluck('logo_id')->unique()->all())->toBe([$id])
        ->and(DB::table('shop_logos')->count())->toBe(1);

    User::whereKey($shop->user->id)->update(['delete_after' => now()->subMinute()]);
    app(AccountEraser::class)->eraseDue();
    expect(DB::table('shop_logos')->count())->toBe(0)->and(DB::table('tenants')->whereNotNull('logo_id')->count())->toBe(0);
});
