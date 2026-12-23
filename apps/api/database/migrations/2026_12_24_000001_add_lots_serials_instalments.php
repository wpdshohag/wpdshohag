<?php

use App\Support\TenantSchema;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** What clothing, medicine, cosmetics and phone shops need: expiry lots, serial numbers, warranty, instalments and returns to suppliers. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('products', function (Blueprint $table) {
            $table->boolean('tracks_expiry')->default(false);
            $table->boolean('tracks_serials')->default(false);
            $table->unsignedSmallInteger('warranty_months')->nullable();
        });
        Schema::table('sale_items', function (Blueprint $table) {
            // As printed on the receipt. The serials table holds where each piece is now.
            $table->jsonb('serials')->nullable();
            $table->date('warranty_until')->nullable();
        });
        Schema::table('sale_return_items', fn (Blueprint $table) => $table->jsonb('serials')->nullable());
        Schema::table('purchase_items', function (Blueprint $table) {
            $table->jsonb('serials')->nullable();
            $table->string('batch_no', 60)->nullable();
            $table->date('expires_on')->nullable();
        });

        // A lot is a part of the stock whose expiry date is known. Lots never add up to more than the stock on hand.
        $this->tenantTable('stock_lots', function (Blueprint $table) {
            $table->uuid('branch_id');
            $table->uuid('variant_id');
            $table->string('batch_no', 60)->nullable();
            $table->date('expires_on');
            $table->decimal('quantity', 14, 3);
            $table->timestampsTz();
            $table->index(['tenant_id', 'expires_on']);
            $this->belongsTo($table, 'branch_id', 'branches');
            $this->belongsTo($table, 'variant_id', 'product_variants');
        });
        DB::statement("CREATE UNIQUE INDEX one_row_per_lot ON stock_lots (tenant_id, branch_id, variant_id, expires_on, coalesce(batch_no, ''))");
        DB::statement('ALTER TABLE stock_lots ADD CONSTRAINT lot_not_negative CHECK (quantity >= 0)');

        $this->tenantTable('lot_movements', function (Blueprint $table) {
            $table->uuid('lot_id');
            $table->uuid('sale_item_id')->nullable();
            $table->string('type', 30);
            $table->decimal('quantity', 14, 3);
            $table->timestampTz('created_at');
            $table->index(['tenant_id', 'lot_id']);
            $table->index(['tenant_id', 'sale_item_id']);
            $this->belongsTo($table, 'lot_id', 'stock_lots');
            $this->belongsTo($table, 'sale_item_id', 'sale_items');
        });

        $this->tenantTable('serials', function (Blueprint $table) {
            $table->uuid('variant_id');
            $table->string('serial', 60);
            $table->string('status', 20);
            $table->uuid('purchase_item_id')->nullable();
            $table->uuid('sale_item_id')->nullable();
            $table->timestampsTz();
            $table->unique(['tenant_id', 'variant_id', 'serial']);
            $table->index(['tenant_id', 'serial']);
            $this->belongsTo($table, 'variant_id', 'product_variants');
            $this->belongsTo($table, 'purchase_item_id', 'purchase_items');
            $this->belongsTo($table, 'sale_item_id', 'sale_items');
        });

        $this->tenantTable('instalments', function (Blueprint $table) {
            $table->uuid('sale_id');
            $table->uuid('customer_id');
            $table->unsignedSmallInteger('position');
            $table->date('due_on');
            $table->decimal('amount', 14, 2);
            $table->timestampTz('created_at');
            $table->unique(['tenant_id', 'sale_id', 'position']);
            $table->index(['tenant_id', 'customer_id']);
            $this->belongsTo($table, 'sale_id', 'sales');
            $this->belongsTo($table, 'customer_id', 'customers');
        });
        DB::statement('ALTER TABLE instalments ADD CONSTRAINT instalment_positive CHECK (amount > 0)');
        Schema::table('payments', function (Blueprint $table) {
            // Set when Baki is collected against one instalment plan. sale_id stays for money taken at the sale itself.
            $table->uuid('plan_sale_id')->nullable();
            $table->index(['tenant_id', 'plan_sale_id']);
            $this->belongsTo($table, 'plan_sale_id', 'sales');
        });

        $this->tenantTable('purchase_returns', function (Blueprint $table) {
            $this->document($table);
            $table->uuid('purchase_id');
            $table->uuid('supplier_id')->nullable();
            $table->decimal('total', 14, 2);
            $table->decimal('credited', 14, 2);
            $table->decimal('refunded', 14, 2);
            $table->decimal('cost', 14, 2);
            $table->string('method', 20);
            $table->string('reason', 255);
            $table->index(['tenant_id', 'purchase_id']);
            $this->belongsTo($table, 'purchase_id', 'purchases');
            $this->belongsTo($table, 'supplier_id', 'suppliers');
        });
        DB::statement('ALTER TABLE purchase_returns ADD CONSTRAINT purchase_return_totals CHECK (total = credited + refunded AND credited >= 0 AND refunded >= 0)');

        $this->tenantTable('purchase_return_items', function (Blueprint $table) {
            $table->uuid('purchase_return_id');
            $table->uuid('purchase_item_id');
            $table->decimal('quantity', 14, 3);
            $table->decimal('amount', 14, 2);
            $table->jsonb('serials')->nullable();
            $table->index(['tenant_id', 'purchase_item_id']);
            $this->belongsTo($table, 'purchase_return_id', 'purchase_returns');
            $this->belongsTo($table, 'purchase_item_id', 'purchase_items');
        });

        TenantSchema::appendOnly('lot_movements', 'instalments', 'purchase_returns', 'purchase_return_items');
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
