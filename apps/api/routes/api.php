<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\CatalogController;
use App\Http\Controllers\Api\ExpenseController;
use App\Http\Controllers\Api\PartyController;
use App\Http\Controllers\Api\PurchaseController;
use App\Http\Controllers\Api\ReportController;
use App\Http\Controllers\Api\SaleController;
use App\Http\Controllers\Api\ShopController;
use Illuminate\Support\Facades\Route;

Route::prefix('auth')->group(function () {
    Route::post('otp', [AuthController::class, 'otp'])->middleware('throttle:otp');
    Route::post('register', [AuthController::class, 'register'])->middleware('throttle:login');
    Route::post('login', [AuthController::class, 'login'])->middleware('throttle:login');
    Route::post('password', [AuthController::class, 'resetPassword'])->middleware('throttle:login');
});

Route::middleware('auth:sanctum')->group(function () {
    Route::get('auth/me', [AuthController::class, 'me']);
    Route::patch('auth/me', [AuthController::class, 'update']);
    Route::post('auth/logout', [AuthController::class, 'logout']);
    Route::post('shops', [ShopController::class, 'store'])->middleware('throttle:10,60');

    Route::middleware('shop')->group(function () {
        Route::get('shop', [ShopController::class, 'show']);
        Route::patch('shop', [ShopController::class, 'update'])->middleware('can.shop:manage_shop');

        Route::get('dashboard', [ReportController::class, 'dashboard']);
        Route::get('reports/profit-loss', [ReportController::class, 'profitLoss'])->middleware('can.shop:view_reports');

        Route::get('categories', [CatalogController::class, 'categories']);
        Route::get('products', [CatalogController::class, 'index']);
        Route::get('products/{variant}/movements', [CatalogController::class, 'movements'])->middleware('can.shop:view_cost');
        Route::middleware('can.shop:manage_products')->group(function () {
            Route::post('products', [CatalogController::class, 'store']);
            Route::patch('products/{variant}', [CatalogController::class, 'update']);
        });
        Route::post('products/{variant}/count', [CatalogController::class, 'count'])->middleware('can.shop:adjust_stock');

        Route::middleware('can.shop:sell')->group(function () {
            Route::get('sales', [SaleController::class, 'index']);
            Route::get('sales/{sale}', [SaleController::class, 'show']);
            Route::post('sales', [SaleController::class, 'store']);
        });
        Route::post('sales/{sale}/reverse', [SaleController::class, 'reverse'])->middleware('can.shop:reverse_sale');

        Route::get('customers', [PartyController::class, 'customers'])->middleware('can.shop:collect_due');
        Route::get('customers/{customer}', [PartyController::class, 'customer'])->middleware('can.shop:collect_due');
        Route::post('customers', [PartyController::class, 'storeCustomer'])->middleware('can.shop:manage_customers');
        Route::patch('customers/{customer}', [PartyController::class, 'updateCustomer'])->middleware('can.shop:manage_customers');
        Route::post('customers/{customer}/payments', [PartyController::class, 'collect'])->middleware('can.shop:collect_due');

        Route::middleware('can.shop:manage_purchases')->group(function () {
            Route::get('suppliers', [PartyController::class, 'suppliers']);
            Route::get('suppliers/{supplier}', [PartyController::class, 'supplier']);
            Route::post('suppliers', [PartyController::class, 'storeSupplier']);
            Route::patch('suppliers/{supplier}', [PartyController::class, 'updateSupplier']);
            Route::get('purchases', [PurchaseController::class, 'index']);
            Route::get('purchases/{purchase}', [PurchaseController::class, 'show']);
            Route::post('purchases', [PurchaseController::class, 'store']);
        });
        Route::post('suppliers/{supplier}/payments', [PartyController::class, 'paySupplier'])->middleware('can.shop:pay_suppliers');

        Route::middleware('can.shop:manage_expenses')->group(function () {
            Route::get('expenses', [ExpenseController::class, 'index']);
            Route::post('expenses', [ExpenseController::class, 'store']);
            Route::post('expenses/{expense}/reverse', [ExpenseController::class, 'reverse']);
        });
    });
});
