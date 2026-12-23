<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\CashController;
use App\Http\Controllers\Api\CatalogController;
use App\Http\Controllers\Api\EmployeeController;
use App\Http\Controllers\Api\ExpenseController;
use App\Http\Controllers\Api\ExportController;
use App\Http\Controllers\Api\ImportController;
use App\Http\Controllers\Api\InstalmentController;
use App\Http\Controllers\Api\PartyController;
use App\Http\Controllers\Api\PurchaseController;
use App\Http\Controllers\Api\ReportController;
use App\Http\Controllers\Api\SaleController;
use App\Http\Controllers\Api\SerialController;
use App\Http\Controllers\Api\ShopController;
use App\Http\Controllers\Api\StockLotController;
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
    Route::post('auth/change-password', [AuthController::class, 'changePassword'])->middleware('throttle:10,1');
    Route::post('auth/invitations', [AuthController::class, 'answerInvitation']);
    Route::post('auth/logout', [AuthController::class, 'logout']);
    Route::post('shops', [ShopController::class, 'store'])->middleware('throttle:10,60');

    Route::middleware('shop')->group(function () {
        Route::get('shop', [ShopController::class, 'show']);
        Route::patch('shop', [ShopController::class, 'update'])->middleware('can.shop:manage_shop');

        Route::get('dashboard', [ReportController::class, 'dashboard']);
        Route::get('reports/profit-loss', [ReportController::class, 'profitLoss'])->middleware('can.shop:view_reports');

        Route::get('reports/employees', [ReportController::class, 'employees'])->middleware('can.shop:view_reports');
        Route::get('export', ExportController::class)->middleware(['can.shop:view_reports', 'throttle:30,1']);

        Route::middleware('can.shop:manage_shop')->group(function () {
            Route::get('employees', [EmployeeController::class, 'index']);
            Route::post('employees', [EmployeeController::class, 'store'])->middleware('throttle:20,60');
            Route::patch('employees/{employee}', [EmployeeController::class, 'update']);
            Route::post('employees/{employee}/password', [EmployeeController::class, 'resetPassword'])->middleware('throttle:20,60');
            Route::get('activity', [EmployeeController::class, 'activity']);
            Route::post('import', ImportController::class);
        });

        Route::middleware('can.shop:manage_cash')->group(function () {
            Route::get('cashbook', [CashController::class, 'show']);
            Route::post('cashbook/moves', [CashController::class, 'move']);
            Route::post('cashbook/counts', [CashController::class, 'count']);
        });

        Route::get('categories', [CatalogController::class, 'categories']);
        Route::get('products', [CatalogController::class, 'index']);
        Route::get('products/{variant}/movements', [CatalogController::class, 'movements'])->middleware('can.shop:view_cost');
        Route::middleware('can.shop:manage_products')->group(function () {
            Route::post('products', [CatalogController::class, 'store']);
            Route::patch('products/{variant}', [CatalogController::class, 'update']);
        });
        Route::middleware('can.shop:manage_products')->group(function () {
            Route::post('products/{variant}/variants', [CatalogController::class, 'addVariant']);
            Route::post('products/{variant}/barcode', [CatalogController::class, 'barcode']);
        });
        Route::get('products/{variant}/lots', [StockLotController::class, 'forProduct']);
        Route::get('lots', [StockLotController::class, 'index']);
        Route::middleware('can.shop:adjust_stock')->group(function () {
            Route::post('products/{variant}/lots', [StockLotController::class, 'store']);
            Route::post('lots/{lot}/undate', [StockLotController::class, 'undate']);
            Route::post('lots/{lot}/discard', [StockLotController::class, 'discard']);
        });
        Route::get('serials', [SerialController::class, 'find'])->middleware('can.shop:sell');
        Route::get('products/{variant}/serials', [SerialController::class, 'inStock']);
        Route::get('products/{variant}', [CatalogController::class, 'show']);
        Route::post('products/{variant}/count', [CatalogController::class, 'count'])->middleware('can.shop:adjust_stock');

        Route::middleware('can.shop:sell')->group(function () {
            Route::get('sales', [SaleController::class, 'index']);
            Route::get('sales/{sale}', [SaleController::class, 'show']);
            Route::post('sales', [SaleController::class, 'store']);
        });
        Route::middleware('can.shop:reverse_sale')->group(function () {
            Route::post('sales/{sale}/reverse', [SaleController::class, 'reverse']);
            Route::post('sales/{sale}/returns/quote', [SaleController::class, 'returnQuote']);
            Route::post('sales/{sale}/returns', [SaleController::class, 'return']);
            Route::post('sales/{sale}/review', [SaleController::class, 'review']);
        });

        Route::get('customers', [PartyController::class, 'customers'])->middleware('can.shop:collect_due');
        Route::get('customers/{customer}', [PartyController::class, 'customer'])->middleware('can.shop:collect_due');
        Route::post('customers', [PartyController::class, 'storeCustomer'])->middleware('can.shop:manage_customers');
        Route::patch('customers/{customer}', [PartyController::class, 'updateCustomer'])->middleware('can.shop:manage_customers');
        Route::post('customers/{customer}/payments', [PartyController::class, 'collect'])->middleware('can.shop:collect_due');

        Route::get('instalments', [InstalmentController::class, 'index'])->middleware('can.shop:collect_due');
        Route::post('instalments/{sale}/payments', [InstalmentController::class, 'collect'])->middleware('can.shop:collect_due');

        Route::post('customers/{customer}/reminders', [PartyController::class, 'remind'])->middleware('can.shop:collect_due');

        Route::middleware('can.shop:manage_purchases')->group(function () {
            Route::get('suppliers', [PartyController::class, 'suppliers']);
            Route::get('suppliers/{supplier}', [PartyController::class, 'supplier']);
            Route::post('suppliers', [PartyController::class, 'storeSupplier']);
            Route::patch('suppliers/{supplier}', [PartyController::class, 'updateSupplier']);
            Route::get('purchases', [PurchaseController::class, 'index']);
            Route::get('purchases/{purchase}', [PurchaseController::class, 'show']);
            Route::post('purchases', [PurchaseController::class, 'store']);
            Route::post('purchases/{purchase}/returns', [PurchaseController::class, 'return']);
        });
        Route::post('suppliers/{supplier}/payments', [PartyController::class, 'paySupplier'])->middleware('can.shop:pay_suppliers');

        Route::middleware('can.shop:manage_expenses')->group(function () {
            Route::get('expenses', [ExpenseController::class, 'index']);
            Route::post('expenses', [ExpenseController::class, 'store']);
            Route::post('expenses/{expense}/reverse', [ExpenseController::class, 'reverse']);
        });
    });
});
