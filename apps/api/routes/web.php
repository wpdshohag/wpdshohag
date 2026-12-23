<?php

use Illuminate\Support\Facades\Route;

// The site's half of the proof that it belongs with the Android app.
Route::get('/.well-known/assetlinks.json', fn () => response()->json(array_map(fn (string $fingerprint) => [
    'relation' => ['delegate_permission/common.handle_all_urls'],
    'target' => ['namespace' => 'android_app', 'package_name' => config('dokanos.android.app_id'), 'sha256_cert_fingerprints' => [$fingerprint]],
], config('dokanos.android.fingerprints'))))->withoutMiddleware('web');

// The interface is a static export copied into public/app. It needs no session, so the web
// middleware group is left out. Unknown paths get the export's own 404 page.
Route::fallback(function (string $path = '') {
    $root = realpath(public_path('app'));
    $path = trim($path, '/');
    abort_if($root === false || str_starts_with($path, 'api/'), 404);

    foreach ([$path === '' ? 'index.html' : "{$path}.html", $path] as $candidate) {
        $file = realpath("{$root}/{$candidate}");
        // realpath() resolves "..", so a request can never leave the export folder.
        if ($file !== false && is_file($file) && str_starts_with($file, $root.DIRECTORY_SEPARATOR)) {
            $type = match (pathinfo($file, PATHINFO_EXTENSION)) {
                'html' => 'text/html; charset=utf-8',
                'txt' => 'text/plain; charset=utf-8',
                'js' => 'text/javascript; charset=utf-8',
                'webmanifest' => 'application/manifest+json',
                'apk' => 'application/vnd.android.package-archive',
                'svg' => 'image/svg+xml',
                default => null,
            };

            return response()->file($file, array_filter(['Cache-Control' => 'no-cache', 'Content-Type' => $type]));
        }
    }
    abort_unless(is_file("{$root}/404.html"), 404);

    return response(file_get_contents("{$root}/404.html"), 404);
})->withoutMiddleware('web');
