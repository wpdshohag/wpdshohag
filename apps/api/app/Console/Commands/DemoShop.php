<?php

namespace App\Console\Commands;

use App\Enums\Role;
use App\Http\Controllers\Api\CatalogController;
use App\Http\Controllers\Api\PartyController;
use App\Http\Controllers\Api\PayrollController;
use App\Http\Controllers\Api\QuoteController;
use App\Http\Controllers\Api\ShopController;
use App\Models\Customer;
use App\Models\Membership;
use App\Models\Supplier;
use App\Models\Tenant;
use App\Models\User;
use App\Models\Worker;
use App\Services\AttendanceService;
use App\Services\Ledger;
use App\Services\MoneyService;
use App\Services\PayrollService;
use App\Services\PurchaseService;
use App\Services\SaleService;
use App\Support\Phone;
use App\Support\TenantContext;
use Brick\Math\RoundingMode;
use Illuminate\Console\Command;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Str;
use Random\Engine\Mt19937;
use Random\Randomizer;

/** Every record goes through the same services as real use, so the books balance. */
class DemoShop extends Command
{
    protected $signature = 'dokanos:demo {phone? : Phone number of an existing account} {--oldest : Use the first account of this site, and do nothing if it has the shop already}';

    protected $description = 'Add an example shop with a month of trade to an account (test sites only)';

    private const DAYS = 30;

    private const NAME = 'ভাই ভাই জেনারেল স্টোর (নমুনা)';

    /** Its records were stored five hours late on a host in another time zone. Records are never edited, so it is hidden. */
    private const RETIRED = 'ভাই ভাই স্টোর (নমুনা)';

    /** name, English name, category, unit, cost, price, opening stock, warn at, typical quantity, popularity */
    private const PRODUCTS = [
        ['মিনিকেট চাল', 'Miniket rice', 'চাল-ডাল', 'kg', '68', '74', '260', '50', 5, 9],
        ['নাজিরশাইল চাল', 'Nazirshail rice', 'চাল-ডাল', 'kg', '78', '86', '140', '30', 5, 4],
        ['মসুর ডাল', 'Red lentil', 'চাল-ডাল', 'kg', '118', '130', '60', '15', 1, 7],
        ['সয়াবিন তেল ১ লিটার', 'Soybean oil 1 litre', 'তেল-মসলা', 'pc', '178', '190', '90', '24', 1, 8],
        ['সরিষার তেল ৫০০ মিলি', 'Mustard oil 500 ml', 'তেল-মসলা', 'pc', '142', '160', '36', '12', 1, 3],
        ['হলুদ গুঁড়া ২০০ গ্রাম', 'Turmeric 200 g', 'তেল-মসলা', 'packet', '82', '95', '48', '10', 1, 3],
        ['লবণ ১ কেজি', 'Salt 1 kg', 'তেল-মসলা', 'packet', '36', '42', '80', '20', 1, 5],
        ['চিনি', 'Sugar', 'চাল-ডাল', 'kg', '112', '120', '70', '20', 1, 6],
        ['ডিম', 'Egg', 'নাস্তা', 'pc', '10.50', '12', '420', '90', 12, 9],
        ['পাউরুটি', 'Bread', 'নাস্তা', 'pc', '48', '55', '40', '6', 1, 5],
        ['চানাচুর ৩০০ গ্রাম', 'Chanachur 300 g', 'নাস্তা', 'packet', '66', '78', '45', '10', 1, 4],
        ['টোস্ট বিস্কুট', 'Toast biscuit', 'নাস্তা', 'packet', '52', '60', '50', '10', 1, 5],
        ['চা পাতা ৪০০ গ্রাম', 'Tea 400 g', 'নাস্তা', 'packet', '196', '220', '30', '8', 1, 4],
        ['কাপড় কাচার সাবান', 'Laundry soap', 'সাবান-প্রসাধনী', 'pc', '22', '27', '96', '24', 2, 5],
        ['গোসলের সাবান ১০০ গ্রাম', 'Bath soap 100 g', 'সাবান-প্রসাধনী', 'pc', '50', '58', '72', '18', 1, 5],
        ['টুথপেস্ট ১৪০ গ্রাম', 'Toothpaste 140 g', 'সাবান-প্রসাধনী', 'pc', '112', '130', '28', '8', 1, 2],
        ['আলু', 'Potato', 'সবজি', 'kg', '22', '28', '180', '30', 2, 8],
        ['পেঁয়াজ', 'Onion', 'সবজি', 'kg', '58', '70', '110', '25', 1, 8],
    ];

    /** name, credit limit, opening balance. No phone numbers: any valid one could belong to a real person. */
    private const CUSTOMERS = [
        ['রহিমা বেগম', '5000', '1240'], ['জসিম উদ্দিন', '3000', '0'],
        ['মাস্টার বাড়ি (আলম)', '8000', '3450'], ['শিউলি আপা', '2000', '380'],
        ['হোটেল মায়ের দোয়া', '15000', '6200'], ['কামাল ভাই', '2500', '0'],
        ['নাসরিন আক্তার', '2000', '650'],
    ];

    public function handle(): int
    {
        if (app()->isProduction()) {
            $this->error('This command adds example records and is refused in production.');

            return self::FAILURE;
        }
        $oldest = $this->option('oldest');
        $user = $oldest
            ? User::orderBy('created_at')->first()
            : User::where('phone', Phone::normalize($this->argument('phone')))->first();
        if ($oldest && (! $user || $this->hasShop($user) || $this->erasedOne($user))) {
            $this->info('No example shop was added.');

            return self::SUCCESS;
        }
        if (! $user) {
            $this->error('No account has this phone number. Sign up first.');

            return self::FAILURE;
        }
        $this->fill($user);
        $this->info('The example shop is ready.');

        return self::SUCCESS;
    }

    private function hasShop(User $user): bool
    {
        $context = app(TenantContext::class);
        TenantContext::identify($user->id);
        try {
            $memberships = Membership::with('tenant')->where('user_id', $user->id)->where('is_active', true)->get();
            foreach ($memberships->filter(fn (Membership $m) => $m->tenant->name === self::RETIRED) as $old) {
                $context->enter($old->tenant, $old->role);
                $old->update(['is_active' => false]);
            }

            return $memberships->contains(fn (Membership $m) => $m->tenant->name === self::NAME);
        } finally {
            $context->leave();
        }
    }

    /** A deploy must not bring back an example shop that the platform erased. The row left behind has no name, so any erased shop counts. */
    private function erasedOne(User $user): bool
    {
        return Tenant::where('owner_id', $user->id)->whereNotNull('erased_at')->exists();
    }

    public function fill(User $user): void
    {
        $context = app(TenantContext::class);
        Auth::setUser($user);
        TenantContext::identify($user->id);

        try {
            $this->trade($user, $context, app(SaleService::class), app(PurchaseService::class), app(MoneyService::class), app(PayrollService::class));
        } finally {
            Carbon::setTestNow();
            $context->leave();
        }
    }

    private function trade(User $user, TenantContext $context, SaleService $sales, PurchaseService $purchases, MoneyService $money, PayrollService $wages): void
    {
        $present = Carbon::now('Asia/Dhaka');
        $start = $present->copy()->subDays(self::DAYS)->setTime(8, 30);
        // A fixed seed gives the same shop every time.
        $random = new Randomizer(new Mt19937(41));
        $chance = fn (int $percent) => $random->getInt(1, 100) <= $percent;
        $post = fn (string $controller, string $method, array $data) => app()->call([app($controller), $method], [
            'request' => tap(Request::create('/', 'POST', $data), fn (Request $r) => $r->setUserResolver(fn () => $user)),
        ])->getData(true)['data'];

        Carbon::setTestNow($start);
        $shop = $post(ShopController::class, 'store', [
            'name' => self::NAME, 'business_type' => 'grocery', 'address' => 'স্টেশন রোড, ময়মনসিংহ', 'opening_cash' => '4500',
        ]);
        $context->enter(Tenant::findOrFail($shop['id']), Role::Owner);

        $products = array_map(fn (array $p) => $post(CatalogController::class, 'store', [
            'name' => $p[0], 'name_alt' => $p[1], 'category' => $p[2], 'unit' => $p[3], 'purchase_cost' => $p[4], 'sale_price' => $p[5],
            'opening_stock' => $p[6], 'min_stock' => $p[7],
        ]), self::PRODUCTS);
        $stock = array_map(fn (array $p) => (int) $p[6], self::PRODUCTS);
        $wheel = [];
        foreach (self::PRODUCTS as $index => $p) {
            array_push($wheel, ...array_fill(0, $p[9], $index));
        }
        $customers = array_map(fn (array $c) => $post(PartyController::class, 'storeCustomer', [
            'name' => $c[0], 'credit_limit' => $c[1], 'opening_balance' => $c[2],
        ])['id'], self::CUSTOMERS);
        $suppliers = array_map(fn (array $s) => $post(PartyController::class, 'storeSupplier', [
            'name' => $s[0], 'opening_balance' => $s[1],
        ])['id'], [['মেসার্স করিম ট্রেডার্স', '12500'], ['নিউ বাজার আড়ত', '0']]);

        $helper = $post(PayrollController::class, 'store', ['name' => 'রাসেল', 'job' => 'দোকান সহকারী', 'monthly_salary' => '4000', 'commission_rate' => '1'])['id'];

        for ($day = 0; $day <= self::DAYS; $day++) {
            $date = $start->copy()->addDays($day);
            // Money first: rent early in the period, small costs now and then.
            foreach ([['rent', '6000', $day === 4], ['electricity', '1350', $day === 11], ['transport', '180', $day % 6 === 3], ['food', '120', $day % 3 === 1]] as [$category, $amount, $due]) {
                if ($due && $this->at($date->copy()->setTime(9, 10), $present)) {
                    $money->expense(['client_id' => (string) Str::uuid(), 'category' => $category, 'amount' => $amount, 'method' => 'cash']);
                }
            }
            if ($day === 9 && $this->at($date->copy()->setTime(9, 20), $present)) {
                foreach ([['kind' => 'salary', 'month' => $date->copy()->subMonthNoOverflow()->format('Y-m')], ['kind' => 'payment', 'method' => 'cash']] as $entry) {
                    $wages->write(Worker::findOrFail($helper), $entry + ['client_id' => (string) Str::uuid(), 'amount' => '4000']);
                }
            }
            if ($this->at($date->copy()->setTime(9, 30), $present)) {
                app(AttendanceService::class)->mark($date->toDateString(), [['worker_id' => $helper, 'status' => match (true) {
                    $date->isFriday() => 'leave', $day % 17 === 6 => 'absent', $day % 11 === 5 => 'half', default => 'present',
                }]]);
            }
            // Restock what is low, except lately, so the alert has something to show.
            $low = $day > self::DAYS - 4 ? [] : array_filter(array_keys($products), fn (int $i) => $stock[$i] < (int) self::PRODUCTS[$i][7] * 1.6);
            if ($low && $this->at($date->copy()->setTime(9, 40), $present)) {
                $items = [];
                $total = 0;
                foreach ($low as $i) {
                    $quantity = (int) self::PRODUCTS[$i][6];
                    $items[] = ['variant_id' => $products[$i]['id'], 'quantity' => (string) $quantity, 'unit_cost' => self::PRODUCTS[$i][4]];
                    $stock[$i] += $quantity;
                    $total += (int) round($quantity * (float) self::PRODUCTS[$i][4]);
                }
                $purchases->create(['client_id' => (string) Str::uuid(), 'supplier_id' => $suppliers[$day % 2], 'items' => $items, 'paid' => (string) intdiv($total, 2), 'method' => 'cash']);
            }

            $count = $random->getInt(9, 17) + ($date->isFriday() ? 6 : 0);
            for ($n = 0; $n < $count; $n++) {
                if (! $this->at($date->copy()->setTime(10, 0)->addMinutes(intdiv(690 * $n, $count) + $random->getInt(0, 20)), $present)) {
                    break;
                }
                $items = [];
                $total = 0;
                for ($k = $random->getInt(1, 5); $k > 0; $k--) {
                    $i = $wheel[$random->getInt(0, count($wheel) - 1)];
                    $quantity = max(1, intdiv(self::PRODUCTS[$i][8] * $random->getInt(1, 3), 2));
                    if (isset($items[$i]) || $stock[$i] < $quantity) {
                        continue;
                    }
                    $stock[$i] -= $quantity;
                    $items[$i] = ['variant_id' => $products[$i]['id'], 'quantity' => (string) $quantity, 'unit_price' => self::PRODUCTS[$i][5]];
                    $total += $quantity * (int) self::PRODUCTS[$i][5];
                }
                if (! $items) {
                    continue;
                }
                $credit = $chance(16);
                $discount = $total > 600 && $chance(30) ? ($total % 10 ?: 10) : 0;
                $method = $chance(72) ? 'cash' : ($chance(70) ? 'bkash' : 'nagad');
                $sales->create([
                    'client_id' => (string) Str::uuid(), 'items' => array_values($items), 'seller_id' => $n % 3 ? null : $helper,
                    'customer_id' => $credit ? $customers[$random->getInt(0, count($customers) - 1)] : null,
                    'invoice_discount' => (string) $discount,
                    'payments' => $credit ? [] : [['method' => $method, 'amount' => (string) ($total - $discount)]],
                ]);
            }
            if ($day % 3 === 2 && $this->at($date->copy()->setTime(20, 15), $present)) {
                foreach (Customer::query()->whereIn('id', $random->pickArrayKeys(array_flip($customers), 3))->get() as $customer) {
                    $balance = (int) (string) app(Ledger::class)->customerBalance($customer->id)->toScale(0, RoundingMode::Down);
                    if ($balance >= 100) {
                        $money->collect($customer, ['client_id' => (string) Str::uuid(), 'amount' => (string) (intdiv($balance, 200) * 100 ?: 100), 'method' => $chance(70) ? 'cash' : 'bkash']);
                    }
                }
            }
            if ($day === 15) {
                $money->paySupplier(Supplier::findOrFail($suppliers[0]), ['client_id' => (string) Str::uuid(), 'amount' => '7000', 'method' => 'bkash']);
            }
            if ($day === self::DAYS - 2) {
                $post(QuoteController::class, 'store', [
                    'client_id' => (string) Str::uuid(), 'customer_id' => $customers[4], 'valid_until' => $date->copy()->addDays(7)->toDateString(), 'note' => 'সাপ্তাহিক বাজার',
                    'items' => array_map(fn (int $i, string $quantity) => ['variant_id' => $products[$i]['id'], 'quantity' => $quantity, 'unit_price' => self::PRODUCTS[$i][5]], [0, 2, 3], ['50', '5', '10']),
                ]);
            }
        }
    }

    /** Moves the clock to a past moment. Returns false for one that has not happened yet. */
    private function at(Carbon $moment, Carbon $present): bool
    {
        if ($moment->greaterThan($present)) {
            return false;
        }
        Carbon::setTestNow($moment);

        return true;
    }
}
