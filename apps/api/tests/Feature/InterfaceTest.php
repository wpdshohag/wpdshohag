<?php

use Illuminate\Support\Facades\File;

beforeEach(function () {
    $this->public = sys_get_temp_dir().'/dokanos-'.bin2hex(random_bytes(6));
    File::makeDirectory("{$this->public}/app", 0755, true);
    File::put("{$this->public}/app/index.html", 'home');
    File::put("{$this->public}/app/pos.html", 'pos');
    File::put("{$this->public}/app/pos.txt", 'payload');
    File::put("{$this->public}/app/404.html", 'missing');
    File::put("{$this->public}/secret.html", 'secret');
    $this->app->usePublicPath($this->public);
});
afterEach(fn () => File::deleteDirectory($this->public));

test('the exported pages and their navigation payloads are served', function (string $url, string $file) {
    $response = $this->get($url)->assertOk()->assertHeader('X-Frame-Options', 'DENY');
    expect($response->baseResponse->getFile()->getFilename())->toBe($file);
})->with([['/', 'index.html'], ['/pos', 'pos.html'], ['/pos.txt', 'pos.txt']]);

test('a path cannot leave the export folder', function (string $url) {
    $this->get($url)->assertNotFound()->assertDontSee('secret');
})->with(['/../secret', '/%2e%2e/secret', '/app/../../secret.html', '/nothing']);

test('the site names the Android app only when its key is known', function () {
    $this->get('/.well-known/assetlinks.json')->assertOk()->assertExactJson([]);
    config(['dokanos.android.fingerprints' => ['AA:BB', 'CC:DD']]);
    $this->get('/.well-known/assetlinks.json')->assertOk()->assertHeader('Content-Type', 'application/json')->assertJsonCount(2)
        ->assertJsonPath('1.target', ['namespace' => 'android_app', 'package_name' => 'com.floeb.dokanos', 'sha256_cert_fingerprints' => ['CC:DD']]);
});

test('an unknown API path answers with JSON', function () {
    $this->getJson('/api/v1/nothing')->assertNotFound()->assertHeader('Content-Type', 'application/json');
});
