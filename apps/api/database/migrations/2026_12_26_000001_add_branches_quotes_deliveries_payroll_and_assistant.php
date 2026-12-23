<?php

use App\Support\TenantSchema;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** What a growing shop needs: several branches, quotations, deliveries with cash on delivery, wages, and questions in Bangla. */
return new class extends Migration
{
    public function up(): void
    {
        $this->branches();
        $this->quotes();
        $this->deliveries();
        $this->payroll();
        $this->assistant();
    }

    private function branches(): void
    {
        Schema::table('branches', function (Blueprint $table) {
            $table->string('phone', 14)->nullable();
            $table->string('address', 255)->nullable();
            $table->boolean('is_active')->default(true);
        });
        // Null means every branch.
        Schema::table('tenant_user_memberships', function (Blueprint $table) {
            $table->uuid('branch_id')->nullable();
            $this->belongsTo($table, 'branch_id', 'branches');
        });
        Schema::table('plans', function (Blueprint $table) {
            $table->unsignedInteger('max_branches')->nullable();
            $table->unsignedInteger('monthly_questions')->default(0);
        });
        foreach (['free' => [1, 0], 'starter' => [1, 10], 'business' => [3, 30], 'premium' => [null, 80]] as $id => [$branches, $questions]) {
            DB::table('plans')->where('id', $id)->update(['max_branches' => $branches, 'monthly_questions' => $questions]);
        }

        Schema::table('serials', function (Blueprint $table) {
            $table->uuid('branch_id')->nullable();
            $this->belongsTo($table, 'branch_id', 'branches');
        });
        // Until now nobody saw this name.
        $this->eachShop(fn (string $id) => DB::table('branches')->where('tenant_id', $id)->where('is_main', true)->where('name', 'Main')->update(['name' => 'মূল দোকান']));
        $this->eachShop(fn (string $id) => DB::table('serials')->where('tenant_id', $id)
            ->update(['branch_id' => DB::table('branches')->where('tenant_id', $id)->where('is_main', true)->value('id')]));
        DB::statement('ALTER TABLE serials ALTER COLUMN branch_id SET NOT NULL');

        Schema::table('cash_moves', function (Blueprint $table) {
            $table->uuid('to_branch_id')->nullable();
            $this->belongsTo($table, 'to_branch_id', 'branches');
        });

        $this->tenantTable('stock_transfers', function (Blueprint $table) {
            // branch_id is where the goods left.
            $this->document($table);
            $table->uuid('to_branch_id');
            $table->decimal('value', 14, 2);
            $table->string('note', 255)->nullable();
            $this->belongsTo($table, 'to_branch_id', 'branches');
        });
        DB::statement('ALTER TABLE stock_transfers ADD CONSTRAINT transfer_goes_elsewhere CHECK (branch_id <> to_branch_id)');
        $this->tenantTable('stock_transfer_items', function (Blueprint $table) {
            $table->uuid('stock_transfer_id');
            $table->uuid('variant_id');
            $table->string('name', 250);
            $table->string('unit', 20);
            $table->decimal('quantity', 14, 3);
            $table->decimal('value', 14, 2);
            $table->jsonb('serials')->nullable();
            $table->index(['tenant_id', 'stock_transfer_id']);
            $this->belongsTo($table, 'stock_transfer_id', 'stock_transfers');
            $this->belongsTo($table, 'variant_id', 'product_variants');
        });
        TenantSchema::appendOnly('stock_transfers', 'stock_transfer_items');
    }

    private function quotes(): void
    {
        $this->tenantTable('quotes', function (Blueprint $table) {
            $this->document($table);
            $table->uuid('customer_id')->nullable();
            // For someone who is not in the customer list.
            $table->string('customer_name', 120)->nullable();
            $table->string('customer_phone', 14)->nullable();
            $table->decimal('subtotal', 14, 2);
            $table->decimal('discount', 14, 2);
            $table->decimal('total', 14, 2);
            $table->date('valid_until');
            $table->string('note', 500)->nullable();
            // open, sold or cancelled. A quote whose day has passed stays open, so it can be extended.
            $table->string('status', 20)->default('open');
            $table->uuid('sale_id')->nullable();
            $table->timestampTz('updated_at')->nullable();
            $table->index(['tenant_id', 'status']);
            $this->belongsTo($table, 'customer_id', 'customers');
            $this->belongsTo($table, 'sale_id', 'sales');
        });
        $this->tenantTable('quote_items', function (Blueprint $table) {
            $table->uuid('quote_id');
            $table->uuid('variant_id')->nullable();
            $table->unsignedSmallInteger('position');
            $table->string('name', 250);
            $table->string('unit', 20);
            $table->decimal('quantity', 14, 3);
            $table->decimal('unit_price', 14, 2);
            $table->decimal('line_total', 14, 2);
            $table->index(['tenant_id', 'quote_id']);
            $this->belongsTo($table, 'quote_id', 'quotes');
            $this->belongsTo($table, 'variant_id', 'product_variants');
        });
        TenantSchema::appendOnly('quote_items');
    }

    private function deliveries(): void
    {
        $this->tenantTable('courier_settlements', function (Blueprint $table) {
            $this->document($table);
            $table->string('courier', 60);
            // What the courier collected, what it kept, and what reached the shop.
            $table->decimal('gross', 14, 2);
            $table->decimal('charge', 14, 2);
            $table->decimal('received', 14, 2);
            $table->string('method', 20);
            $table->string('reference', 60)->nullable();
            // What the courier kept, as an expense of the shop.
            $table->uuid('expense_id')->nullable();
            $table->string('status', 20)->default('posted');
            $table->timestampTz('updated_at')->nullable();
            $this->belongsTo($table, 'expense_id', 'expenses');
        });
        DB::statement('ALTER TABLE courier_settlements ADD CONSTRAINT settlement_totals CHECK (gross = charge + received AND charge >= 0 AND received >= 0)');

        $this->tenantTable('deliveries', function (Blueprint $table) {
            $table->uuid('branch_id');
            $table->uuid('user_id');
            $table->uuid('sale_id');
            $table->uuid('customer_id')->nullable();
            $table->string('courier', 60);
            $table->string('tracking', 80)->nullable();
            $table->string('recipient', 120);
            $table->string('phone', 14);
            $table->string('address', 500);
            $table->string('note', 255)->nullable();
            // Money the courier takes from the customer for this sale.
            $table->decimal('cod_amount', 14, 2);
            // packed, sent, delivered, settled, returned or cancelled
            $table->string('status', 20)->default('packed');
            $table->uuid('settlement_id')->nullable();
            $table->timestampTz('sent_at')->nullable();
            $table->timestampTz('delivered_at')->nullable();
            $table->timestampTz('closed_at')->nullable();
            $table->timestampsTz();
            $table->index(['tenant_id', 'status']);
            $table->index(['tenant_id', 'sale_id']);
            $table->foreign('user_id')->references('id')->on('users');
            $this->belongsTo($table, 'branch_id', 'branches');
            $this->belongsTo($table, 'sale_id', 'sales');
            $this->belongsTo($table, 'customer_id', 'customers');
            $this->belongsTo($table, 'settlement_id', 'courier_settlements');
        });
        DB::statement('ALTER TABLE deliveries ADD CONSTRAINT cod_not_negative CHECK (cod_amount >= 0)');
        DB::statement("CREATE UNIQUE INDEX one_delivery_per_sale ON deliveries (tenant_id, sale_id) WHERE status NOT IN ('returned', 'cancelled')");
    }

    private function payroll(): void
    {
        $this->tenantTable('workers', function (Blueprint $table) {
            $table->uuid('branch_id')->nullable();
            $table->string('name', 120);
            $table->string('phone', 14)->nullable();
            $table->string('job', 80)->nullable();
            $table->decimal('monthly_salary', 14, 2);
            $table->date('joined_on')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestampsTz();
            $this->belongsTo($table, 'branch_id', 'branches');
        });
        $this->tenantTable('pay_entries', function (Blueprint $table) {
            $this->document($table);
            $table->uuid('worker_id');
            // salary, bonus, deduction or payment. A payment above what was earned is an advance.
            $table->string('kind', 20);
            // The first day of the month a salary is for.
            $table->date('month')->nullable();
            $table->decimal('amount', 14, 2);
            $table->string('method', 20)->nullable();
            $table->string('note', 255)->nullable();
            $table->string('status', 20)->default('posted');
            $table->timestampTz('updated_at')->nullable();
            $table->index(['tenant_id', 'worker_id']);
            $this->belongsTo($table, 'worker_id', 'workers');
        });
        DB::statement('ALTER TABLE pay_entries ADD CONSTRAINT pay_positive CHECK (amount > 0)');
        DB::statement("CREATE UNIQUE INDEX one_salary_per_month ON pay_entries (tenant_id, worker_id, month) WHERE kind = 'salary' AND status = 'posted'");
    }

    private function assistant(): void
    {
        // Off until the owner agrees that the shop's figures go to the company that runs the model.
        Schema::table('tenants', fn (Blueprint $table) => $table->boolean('assistant_enabled')->default(false));
        $this->tenantTable('assistant_questions', function (Blueprint $table) {
            $table->foreignUuid('user_id')->constrained();
            $table->uuid('conversation_id');
            $table->text('question');
            $table->text('answer')->nullable();
            // asking, answered or failed
            $table->string('status', 20);
            // The reports the answer was read from, with their days.
            $table->jsonb('sources')->nullable();
            $table->unsignedInteger('input_tokens')->default(0);
            $table->unsignedInteger('output_tokens')->default(0);
            $table->timestampsTz();
            $table->index(['tenant_id', 'user_id', 'created_at']);
        });
    }

    /** Runs with each shop selected, because row security hides shop records otherwise. */
    private function eachShop(callable $work): void
    {
        foreach (DB::table('tenants')->pluck('id') as $id) {
            DB::select("SELECT set_config('app.tenant_id', ?, true)", [$id]);
            $work($id);
        }
        DB::select("SELECT set_config('app.tenant_id', '', true)");
    }

    private function tenantTable(string $name, Closure $columns): void
    {
        Schema::create($name, function (Blueprint $table) use ($columns) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained();
            $table->unique(['tenant_id', 'id']);
            $columns($table);
        });
        TenantSchema::isolate($name);
    }

    private function belongsTo(Blueprint $table, string $column, string $parent): void
    {
        $table->foreign(['tenant_id', $column])->references(['tenant_id', 'id'])->on($parent);
    }

    private function document(Blueprint $table): void
    {
        $table->uuid('branch_id');
        $table->uuid('user_id');
        $table->uuid('client_id');
        $table->char('client_hash', 64);
        $table->string('number', 30);
        $table->timestampTz('occurred_at');
        $table->timestampTz('created_at');
        $table->unique(['tenant_id', 'client_id']);
        $table->unique(['tenant_id', 'number']);
        $table->index(['tenant_id', 'occurred_at']);
        $table->foreign('user_id')->references('id')->on('users');
        $this->belongsTo($table, 'branch_id', 'branches');
    }
};
