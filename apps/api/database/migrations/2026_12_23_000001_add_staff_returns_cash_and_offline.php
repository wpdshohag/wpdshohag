<?php

use App\Support\TenantSchema;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** Employees, returns of part of a sale, the cash book, Baki reminders and sales made without internet. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            // Set while an account exists only because this shop made it. That shop may then reset its password.
            $table->foreignUuid('managed_by')->nullable()->constrained('tenants');
            $table->boolean('must_change_password')->default(false);
        });
        Schema::table('tenant_user_memberships', function (Blueprint $table) {
            // An existing account must accept before it can enter the shop.
            $table->boolean('is_invited')->default(false);
            // Null means the usual permissions of the role.
            $table->jsonb('permissions')->nullable();
        });

        Schema::table('customers', function (Blueprint $table) {
            $table->date('due_date')->nullable();
            $table->timestampTz('last_reminded_at')->nullable();
            $table->index(['tenant_id', 'due_date']);
        });

        Schema::table('sales', function (Blueprint $table) {
            $table->timestampTz('synced_at')->nullable();
            // Rules that an offline sale broke. The goods had already left the shop, so it is kept and reviewed.
            $table->jsonb('flags')->nullable();
            $table->timestampTz('reviewed_at')->nullable();
            $table->foreignUuid('reviewed_by')->nullable()->constrained('users');
        });
        DB::statement('CREATE INDEX sales_to_review ON sales (tenant_id) WHERE flags IS NOT NULL AND reviewed_at IS NULL');
        // A line without a product is an amount typed at the till. It has no stock and no known cost.
        DB::statement('ALTER TABLE sale_items ALTER COLUMN variant_id DROP NOT NULL');

        $this->tenantTable('sale_returns', function (Blueprint $table) {
            $this->document($table);
            $table->uuid('sale_id');
            $table->uuid('customer_id')->nullable();
            $table->decimal('total', 14, 2);
            $table->decimal('credited', 14, 2);
            $table->decimal('refunded', 14, 2);
            $table->decimal('cost', 14, 2);
            $table->string('method', 20);
            $table->boolean('restocked');
            $table->string('reason', 255);
            $table->index(['tenant_id', 'sale_id']);
            $this->belongsTo($table, 'sale_id', 'sales');
            $this->belongsTo($table, 'customer_id', 'customers');
        });
        DB::statement('ALTER TABLE sale_returns ADD CONSTRAINT return_totals CHECK (total = credited + refunded AND credited >= 0 AND refunded >= 0)');

        $this->tenantTable('sale_return_items', function (Blueprint $table) {
            $table->uuid('sale_return_id');
            $table->uuid('sale_item_id');
            $table->decimal('quantity', 14, 3);
            $table->decimal('amount', 14, 2);
            $table->decimal('cost', 14, 2);
            $table->index(['tenant_id', 'sale_item_id']);
            $table->index(['tenant_id', 'sale_return_id']);
            $this->belongsTo($table, 'sale_return_id', 'sale_returns');
            $this->belongsTo($table, 'sale_item_id', 'sale_items');
        });

        $this->tenantTable('cash_moves', function (Blueprint $table) {
            $this->document($table);
            $table->string('kind', 20);
            $table->decimal('amount', 14, 2);
            $table->string('method', 20);
            $table->string('to_method', 20)->nullable();
            $table->string('note', 255)->nullable();
        });

        $this->tenantTable('cash_counts', function (Blueprint $table) {
            $this->document($table);
            $table->decimal('expected', 14, 2);
            $table->decimal('counted', 14, 2);
            $table->decimal('difference', 14, 2);
            $table->string('note', 255)->nullable();
        });
        DB::statement('ALTER TABLE cash_counts ADD CONSTRAINT count_difference CHECK (difference = counted - expected)');

        $this->tenantTable('reminders', function (Blueprint $table) {
            $table->uuid('customer_id');
            $table->uuid('user_id');
            $table->string('channel', 20);
            $table->decimal('balance', 14, 2);
            $table->timestampTz('created_at');
            $table->index(['tenant_id', 'customer_id', 'created_at']);
            $table->foreign('user_id')->references('id')->on('users');
            $this->belongsTo($table, 'customer_id', 'customers');
        });

        TenantSchema::appendOnly('sale_returns', 'sale_return_items', 'cash_moves', 'cash_counts', 'reminders');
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
