<?php

use Illuminate\Support\Facades\Route;

// The interface is a static export copied into public/app. Unknown paths get its 404 page.
Route::fallback(function (string $path = '') {
    $root = public_path('app');
    $path = trim($path, '/');
    abort_if(str_starts_with($path, 'api/') || str_contains($path, '..'), 404);
    foreach ([$path === '' ? 'index.html' : "{$path}.html", "{$path}/index.html"] as $file) {
        if (is_file("{$root}/{$file}")) {
            return response()->file("{$root}/{$file}", ['Cache-Control' => 'no-cache']);
        }
    }
    abort_unless(is_file("{$root}/404.html"), 404);

    return response(file_get_contents("{$root}/404.html"), 404);
});
