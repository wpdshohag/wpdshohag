<?php

use App\Http\Controllers\Admin\AuthController;
use App\Http\Controllers\Admin\OverviewController;
use App\Http\Controllers\Admin\PaymentController;
use App\Http\Controllers\Admin\SettingController;
use App\Http\Controllers\Admin\ShopController;
use App\Http\Controllers\Admin\TicketController;
use Illuminate\Support\Facades\Route;

Route::post('login', [AuthController::class, 'login'])->middleware('throttle:admin-login');
Route::post('setup', [AuthController::class, 'setup'])->middleware('throttle:admin-login');

Route::middleware(['auth:platform', 'platform'])->group(function () {
    Route::get('me', [AuthController::class, 'me']);
    Route::post('password', [AuthController::class, 'password'])->middleware('throttle:10,1');
    Route::post('logout', [AuthController::class, 'logout']);

    Route::get('overview', [OverviewController::class, 'show']);
    Route::get('waiting', [OverviewController::class, 'waiting']);
    Route::get('health', [OverviewController::class, 'health']);
    Route::get('events', [OverviewController::class, 'events']);

    Route::get('shops', [ShopController::class, 'index']);
    Route::post('shops/bulk', [ShopController::class, 'bulk'])->middleware('throttle:20,1,bulk');
    Route::get('shops/{shop}', [ShopController::class, 'show'])->whereUuid('shop');
    Route::post('shops/{shop}/days', [ShopController::class, 'grant'])->whereUuid('shop');
    Route::post('shops/{shop}/block', [ShopController::class, 'block'])->whereUuid('shop');
    Route::post('shops/{shop}/unblock', [ShopController::class, 'unblock'])->whereUuid('shop');

    Route::post('shops/{shop}/erase', [ShopController::class, 'erase'])->whereUuid('shop')->middleware('throttle:5,1,erase');

    Route::get('payments', [PaymentController::class, 'index']);
    Route::post('payments/{payment}/review', [PaymentController::class, 'review'])->whereUuid('payment');

    Route::get('tickets', [TicketController::class, 'index']);
    Route::get('tickets/{ticket}', [TicketController::class, 'show'])->whereUuid('ticket');
    Route::post('tickets/{ticket}/messages', [TicketController::class, 'reply'])->whereUuid('ticket');
    Route::post('tickets/{ticket}/close', [TicketController::class, 'close'])->whereUuid('ticket');

    Route::get('settings', [SettingController::class, 'show']);
    Route::patch('settings', [SettingController::class, 'update']);
    Route::put('settings/google', [SettingController::class, 'google']);
    Route::put('settings/sms', [SettingController::class, 'sms']);
    Route::delete('settings/sms', [SettingController::class, 'forgetSms']);
    Route::get('settings/sms/balance', [SettingController::class, 'smsBalance'])->middleware('throttle:20,1');
    Route::post('settings/sms/test', [SettingController::class, 'testSms'])->middleware('throttle:5,1');
    Route::patch('plans/{plan}', [SettingController::class, 'plan']);
});
