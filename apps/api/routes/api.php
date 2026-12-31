<?php

use App\Http\Controllers\Api\AssistantController;
use App\Http\Controllers\Api\AttendanceController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\BillingController;
use App\Http\Controllers\Api\BranchController;
use App\Http\Controllers\Api\CashController;
use App\Http\Controllers\Api\CatalogController;
use App\Http\Controllers\Api\DeliveryController;
use App\Http\Controllers\Api\EmployeeController;
use App\Http\Controllers\Api\ExpenseController;
use App\Http\Controllers\Api\ExportController;
use App\Http\Controllers\Api\ImportController;
use App\Http\Controllers\Api\InstalmentController;
use App\Http\Controllers\Api\LogoController;
use App\Http\Controllers\Api\NoticeController;
use App\Http\Controllers\Api\PartyController;
use App\Http\Controllers\Api\PayrollController;
use App\Http\Controllers\Api\PurchaseController;
use App\Http\Controllers\Api\QuoteController;
use App\Http\Controllers\Api\ReportController;
use App\Http\Controllers\Api\SaleController;
use App\Http\Controllers\Api\SerialController;
use App\Http\Controllers\Api\ShopBooksController;
use App\Http\Controllers\Api\ShopController;
use App\Http\Controllers\Api\StockLotController;
use App\Http\Controllers\Api\StockTransferController;
use App\Http\Controllers\Api\SupportController;
use App\Http\Controllers\Api\VatController;
use App\Services\GoogleSignIn;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

Route::prefix('auth')->group(function () {
    Route::post('otp', [AuthController::class, 'otp'])->middleware('throttle:otp');
    Route::post('register', [AuthController::class, 'register'])->middleware('throttle:login');
    Route::post('login', [AuthController::class, 'login'])->middleware('throttle:login');
    Route::post('password', [AuthController::class, 'resetPassword'])->middleware('throttle:login');
    Route::post('google', [AuthController::class, 'google'])->middleware('throttle:google');
    Route::post('delete', [AuthController::class, 'delete'])->middleware('throttle:login');
});

// Prices for the public front page.
Route::get('plans', [BillingController::class, 'offers'])->middleware('throttle:60,1');

// The phone app asks whether there is a newer one. Some hosts drop the Authorization header, and then no phone stays
// signed in, so a deploy can ask here whether a token gets through.
Route::get('app', fn (Request $request) => response()->json(['data' => ['version' => config('dokanos.mobile.version'), 'url' => url(config('dokanos.mobile.file')), 'token_arrives' => $request->bearerToken() !== null,
    'google' => GoogleSignIn::settings()]]))->middleware('throttle:60,1,app'); // A count of its own: limits without a name share one per person.

// Called by the payment company, so no one is signed in. See BillingController::callback.
Route::post('billing/sslcommerz/{result}', [BillingController::class, 'callback'])->whereIn('result', ['success', 'fail', 'cancel', 'ipn'])->middleware('throttle:120,1');

Route::prefix('admin')->group(base_path('routes/admin.php'));

Route::middleware('auth:sanctum')->group(function () {
    Route::get('auth/me', [AuthController::class, 'me']);
    Route::patch('auth/me', [AuthController::class, 'update']);
    Route::post('auth/change-password', [AuthController::class, 'changePassword'])->middleware('throttle:10,1');
    Route::put('auth/google', [AuthController::class, 'linkGoogle'])->middleware('throttle:google');
    Route::delete('auth/google', [AuthController::class, 'unlinkGoogle']);
    Route::post('auth/invitations', [AuthController::class, 'answerInvitation']);
    Route::post('auth/logout', [AuthController::class, 'logout']);
    Route::post('shops', [ShopController::class, 'store'])->middleware('throttle:10,60');

    Route::middleware('shop')->group(function () {
        Route::get('shop', [ShopController::class, 'show']);
        Route::patch('shop', [ShopController::class, 'update'])->middleware('can.shop:manage_shop');

        Route::get('shop/logo', [LogoController::class, 'show']);
        Route::middleware('can.shop:manage_shop')->prefix('shop')->group(function () {
            Route::put('logo', [LogoController::class, 'store'])->middleware('throttle:20,10,logo');
            Route::delete('logo', [LogoController::class, 'destroy']);
            Route::get('backup', [ShopBooksController::class, 'backup'])->middleware('throttle:10,10');
            Route::get('books', [ShopBooksController::class, 'index']);
            // Each of these asks for the password, so guessing is slowed down.
            Route::middleware('throttle:10,10')->group(function () {
                Route::post('reset', [ShopBooksController::class, 'reset']);
                Route::post('restore', [ShopBooksController::class, 'restore']);
                Route::post('books/{books}/open', [ShopBooksController::class, 'open'])->whereUuid('books');
            });
        });

        Route::middleware('can.shop:manage_shop')->prefix('billing')->group(function () {
            Route::get('/', [BillingController::class, 'show']);
            Route::post('quote', [BillingController::class, 'quote']);
            Route::post('pay', [BillingController::class, 'pay'])->middleware('throttle:10,60');
            Route::post('payments/{payment}/check', [BillingController::class, 'check'])->whereUuid('payment')->middleware('throttle:30,1');
        });

        Route::get('assistant', [AssistantController::class, 'index']);
        Route::get('assistant/facts/{fact}', [AssistantController::class, 'fact'])->where('fact', '[a-z_]+');
        Route::post('assistant', [AssistantController::class, 'ask'])->middleware('throttle:10,1');

        Route::get('notices', [NoticeController::class, 'index']);
        Route::post('notices/seen', [NoticeController::class, 'seen']);

        Route::get('support', [SupportController::class, 'index']);
        Route::post('support', [SupportController::class, 'store'])->middleware('throttle:10,60');
        Route::get('support/{ticket}', [SupportController::class, 'show'])->whereUuid('ticket');
        Route::post('support/{ticket}/messages', [SupportController::class, 'reply'])->whereUuid('ticket')->middleware('throttle:30,60');

        Route::get('dashboard', [ReportController::class, 'dashboard']);
        Route::get('reports/profit-loss', [ReportController::class, 'profitLoss'])->middleware('can.shop:view_reports');

        Route::get('reports/vat', [ReportController::class, 'vat'])->middleware('can.shop:view_reports');
        Route::middleware('can.shop:view_reports')->group(function () {
            Route::get('vat/return', [VatController::class, 'return']);
            Route::get('vat/large-bills', [VatController::class, 'largeBills']);
            Route::get('vat/register', [VatController::class, 'registerPages']);
            Route::get('vat/register/{variant}', [VatController::class, 'register'])->whereUuid('variant');
        });
        Route::get('reports/employees', [ReportController::class, 'employees'])->middleware('can.shop:view_reports');
        Route::name('branches.')->group(function () {
            Route::get('branches', [BranchController::class, 'index'])->name('index');
            Route::post('branches', [BranchController::class, 'store'])->middleware('can.shop:manage_shop')->name('store');
            Route::patch('branches/{branch}', [BranchController::class, 'update'])->middleware('can.shop:manage_shop')->name('update');
        });
        Route::middleware('can.shop:adjust_stock')->group(function () {
            Route::get('transfers', [StockTransferController::class, 'index']);
            Route::post('transfers', [StockTransferController::class, 'store']);
            Route::get('transfers/{transfer}', [StockTransferController::class, 'show']);
        });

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
            Route::post('sales', [SaleController::class, 'store'])->name('sales.store');
            Route::get('sales/{sale}/vat', [VatController::class, 'papers']);
            Route::put('sales/{sale}/vat', [VatController::class, 'buyer']);
            Route::get('sellers', [SaleController::class, 'sellers']);
        });
        Route::middleware('can.shop:sell')->group(function () {
            Route::get('quotes', [QuoteController::class, 'index']);
            Route::post('quotes', [QuoteController::class, 'store']);
            Route::get('quotes/{quote}', [QuoteController::class, 'show']);
            Route::patch('quotes/{quote}', [QuoteController::class, 'update']);
        });
        Route::middleware('can.shop:collect_due')->group(function () {
            Route::get('deliveries', [DeliveryController::class, 'index']);
            Route::post('sales/{sale}/delivery', [DeliveryController::class, 'store']);
            Route::patch('deliveries/{delivery}', [DeliveryController::class, 'update']);
            Route::post('deliveries/{delivery}/move', [DeliveryController::class, 'move']);
        });
        Route::middleware('can.shop:manage_cash')->group(function () {
            Route::get('settlements', [DeliveryController::class, 'settlements']);
            Route::post('settlements', [DeliveryController::class, 'settle']);
            Route::post('settlements/{settlement}/reverse', [DeliveryController::class, 'reverseSettlement']);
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

        Route::post('customers/{customer}/sms', [PartyController::class, 'sendReminder'])->middleware(['can.shop:collect_due', 'throttle:60,60']);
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

        Route::middleware('can.shop:mark_attendance')->group(function () {
            Route::get('attendance', [AttendanceController::class, 'day']);
            Route::put('attendance', [AttendanceController::class, 'mark']);
            Route::get('attendance/month', [AttendanceController::class, 'month']);
        });

        Route::middleware('can.shop:manage_payroll')->prefix('payroll')->group(function () {
            Route::get('/', [PayrollController::class, 'index']);
            Route::post('run', [PayrollController::class, 'run']);
            Route::post('workers', [PayrollController::class, 'store']);
            Route::get('workers/{worker}', [PayrollController::class, 'show'])->whereUuid('worker');
            Route::patch('workers/{worker}', [PayrollController::class, 'update'])->whereUuid('worker');
            Route::post('workers/{worker}/entries', [PayrollController::class, 'write'])->whereUuid('worker');
            Route::post('entries/{entry}/reverse', [PayrollController::class, 'reverse']);
        });

        Route::middleware('can.shop:manage_expenses')->group(function () {
            Route::get('expenses', [ExpenseController::class, 'index']);
            Route::post('expenses', [ExpenseController::class, 'store']);
            Route::post('expenses/{expense}/reverse', [ExpenseController::class, 'reverse']);
        });
    });
});
