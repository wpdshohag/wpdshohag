<?php

use App\Http\Controllers\Admin\AuthController;
use App\Http\Controllers\Admin\OverviewController;
use App\Http\Controllers\Admin\PaymentController;
use App\Http\Controllers\Admin\SettingController;
use App\Http\Controllers\Admin\ShopController;
use App\Http\Controllers\Admin\TicketController;
use Illuminate\Support\Facades\Route;

Route::post('login', [AuthController::class, 'login'])->middleware('throttle:admin-login');

Route::middleware(['auth:platform', 'platform'])->group(function () {
    Route::get('me', [AuthController::class, 'me']);
    Route::post('password', [AuthController::class, 'password'])->middleware('throttle:10,1');
    Route::post('logout', [AuthController::class, 'logout']);

    Route::get('overview', [OverviewController::class, 'show']);
    Route::get('health', [OverviewController::class, 'health']);
    Route::get('events', [OverviewController::class, 'events']);

    Route::get('shops', [ShopController::class, 'index']);
    Route::get('shops/{shop}', [ShopController::class, 'show'])->whereUuid('shop');
    Route::post('shops/{shop}/days', [ShopController::class, 'grant'])->whereUuid('shop');
    Route::post('shops/{shop}/block', [ShopController::class, 'block'])->whereUuid('shop');
    Route::post('shops/{shop}/unblock', [ShopController::class, 'unblock'])->whereUuid('shop');

    Route::get('payments', [PaymentController::class, 'index']);
    Route::post('payments/{payment}/review', [PaymentController::class, 'review'])->whereUuid('payment');

    Route::get('tickets', [TicketController::class, 'index']);
    Route::get('tickets/{ticket}', [TicketController::class, 'show'])->whereUuid('ticket');
    Route::post('tickets/{ticket}/messages', [TicketController::class, 'reply'])->whereUuid('ticket');
    Route::post('tickets/{ticket}/close', [TicketController::class, 'close'])->whereUuid('ticket');

    Route::get('settings', [SettingController::class, 'show']);
    Route::patch('settings', [SettingController::class, 'update']);
    Route::patch('plans/{plan}', [SettingController::class, 'plan']);
});
