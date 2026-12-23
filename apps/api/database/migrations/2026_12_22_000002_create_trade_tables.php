<?php

use App\Support\TenantSchema;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Catalogue, stock, trade and ledger tables.
 * Every foreign key between tenant tables includes tenant_id, so a row can never point at another shop.
 */
return new class extends Migration
{
    public function up(): void
    {
        $this->tenantTable('product_categories', function (Blueprint $table) {
            $table->string('name', 80);
            $table->timestampsTz();
            $table->unique(['tenant_id', 'name']);
        });

        $this->tenantTable('products', function (Blueprint $table) {
            $table->uuid('category_id')->nullable();
            $table->string('name', 160);
            $table->string('name_alt', 160)->nullable();
            $table->string('unit', 20);
            $table->boolean('is_active')->default(true);
            $table->timestampsTz();
            $table->softDeletesTz();
            $this->belongsTo($table, 'category_id', 'product_categories');
        });

        $this->tenantTable('product_variants', function (Blueprint $table) {
            $table->uuid('product_id');
            $table->string('label', 80)->nullable();
            $table->string('sku', 60)->nullable();
            $table->string('barcode', 60)->nullable();
            $table->decimal('sale_price', 14, 2);
            $table->decimal('wholesale_price', 14, 2)->nullable();
            $table->decimal('min_stock', 14, 3)->default(0);
            $table->timestampsTz();
            $table->softDeletesTz();
            $this->belongsTo($table, 'product_id', 'products');
        });
        DB::statement('CREATE UNIQUE INDEX variants_barcode_unique ON product_variants (tenant_id, barcode) WHERE barcode IS NOT NULL AND deleted_at IS NULL');
        DB::statement('CREATE UNIQUE INDEX variants_sku_unique ON product_variants (tenant_id, sku) WHERE sku IS NOT NULL AND deleted_at IS NULL');

        foreach (['customers', 'suppliers'] as $party) {
            $this->tenantTable($party, function (Blueprint $table) use ($party) {
                $table->string('name', 120);
                $table->string('phone', 14)->nullable();
                $table->string('address', 255)->nullable();
                $table->text('note')->nullable();
                if ($party === 'customers') {
                    $table->decimal('credit_limit', 14, 2)->nullable();
                }
                $table->timestampsTz();
                $table->softDeletesTz();
            });
            DB::statement("CREATE UNIQUE INDEX {$party}_phone_unique ON {$party} (tenant_id, phone) WHERE phone IS NOT NULL AND deleted_at IS NULL");
        }

        $this->tenantTable('journal_entries', function (Blueprint $table) {
            $table->uuid('branch_id');
            $table->uuid('user_id');
            $table->string('type', 30);
            $table->string('source_type', 30)->nullable();
            $table->uuid('source_id')->nullable();
            $table->uuid('reverses_id')->nullable();
            $table->string('memo', 255)->nullable();
            $table->timestampTz('occurred_at');
            $table->timestampTz('created_at');
            $table->index(['tenant_id', 'occurred_at']);
            $table->index(['tenant_id', 'source_type', 'source_id']);
            $table->unique(['tenant_id', 'reverses_id']);
            $table->foreign('user_id')->references('id')->on('users');
            $this->belongsTo($table, 'branch_id', 'branches');
            $this->belongsTo($table, 'reverses_id', 'journal_entries');
        });

        $this->tenantTable('ledger_entries', function (Blueprint $table) {
            $table->uuid('journal_entry_id');
            $table->string('account', 30);
            $table->uuid('customer_id')->nullable();
            $table->uuid('supplier_id')->nullable();
            $table->decimal('debit', 14, 2)->default(0);
            $table->decimal('credit', 14, 2)->default(0);
            $table->index(['tenant_id', 'account']);
            $table->index(['tenant_id', 'journal_entry_id']);
            $table->index(['tenant_id', 'customer_id']);
            $table->index(['tenant_id', 'supplier_id']);
            $this->belongsTo($table, 'journal_entry_id', 'journal_entries');
            $this->belongsTo($table, 'customer_id', 'customers');
            $this->belongsTo($table, 'supplier_id', 'suppliers');
        });

        $this->tenantTable('inventory', function (Blueprint $table) {
            $table->uuid('branch_id');
            $table->uuid('variant_id');
            $table->decimal('quantity', 14, 3)->default(0);
            $table->decimal('value', 14, 2)->default(0);
            $table->decimal('last_unit_cost', 18, 6)->default(0);
            $table->timestampsTz();
            $table->unique(['tenant_id', 'branch_id', 'variant_id']);
            $this->belongsTo($table, 'branch_id', 'branches');
            $this->belongsTo($table, 'variant_id', 'product_variants');
        });

        $this->tenantTable('stock_movements', function (Blueprint $table) {
            $table->uuid('branch_id');
            $table->uuid('variant_id');
            $table->uuid('journal_entry_id');
            $table->uuid('user_id');
            $table->string('type', 30);
            $table->decimal('quantity', 14, 3);
            $table->decimal('value', 14, 2);
            $table->decimal('balance_after', 14, 3);
            $table->string('reason', 255)->nullable();
            $table->timestampTz('occurred_at');
            $table->timestampTz('created_at');
            $table->index(['tenant_id', 'variant_id', 'created_at']);
            $table->foreign('user_id')->references('id')->on('users');
            $this->belongsTo($table, 'branch_id', 'branches');
            $this->belongsTo($table, 'variant_id', 'product_variants');
            $this->belongsTo($table, 'journal_entry_id', 'journal_entries');
        });

        $this->tenantTable('sales', function (Blueprint $table) {
            $this->document($table);
            $table->uuid('customer_id')->nullable();
            $table->decimal('subtotal', 14, 2);
            $table->decimal('item_discount', 14, 2);
            $table->decimal('invoice_discount', 14, 2);
            $table->decimal('total', 14, 2);
            $table->decimal('paid', 14, 2);
            $table->decimal('due', 14, 2);
            $table->decimal('change', 14, 2);
            $table->decimal('cost', 14, 2);
            $table->index(['tenant_id', 'customer_id']);
            $this->belongsTo($table, 'customer_id', 'customers');
        });

        $this->tenantTable('sale_items', function (Blueprint $table) {
            $table->uuid('sale_id');
            $table->uuid('variant_id');
            $table->string('name', 250);
            $table->string('unit', 20);
            $table->decimal('quantity', 14, 3);
            $table->decimal('unit_price', 14, 2);
            $table->decimal('discount', 14, 2);
            $table->decimal('line_total', 14, 2);
            $table->decimal('cost', 14, 2);
            $table->index(['tenant_id', 'sale_id']);
            $table->index(['tenant_id', 'variant_id']);
            $this->belongsTo($table, 'sale_id', 'sales');
            $this->belongsTo($table, 'variant_id', 'product_variants');
        });

        $this->tenantTable('purchases', function (Blueprint $table) {
            $this->document($table);
            $table->uuid('supplier_id')->nullable();
            $table->string('reference', 60)->nullable();
            $table->decimal('subtotal', 14, 2);
            $table->decimal('discount', 14, 2);
            $table->decimal('total', 14, 2);
            $table->decimal('paid', 14, 2);
            $table->decimal('due', 14, 2);
            $table->index(['tenant_id', 'supplier_id']);
            $this->belongsTo($table, 'supplier_id', 'suppliers');
        });

        $this->tenantTable('purchase_items', function (Blueprint $table) {
            $table->uuid('purchase_id');
            $table->uuid('variant_id');
            $table->string('name', 250);
            $table->string('unit', 20);
            $table->decimal('quantity', 14, 3);
            $table->decimal('unit_cost', 14, 2);
            $table->decimal('line_total', 14, 2);
            $table->decimal('landed_value', 14, 2);
            $table->index(['tenant_id', 'purchase_id']);
            $this->belongsTo($table, 'purchase_id', 'purchases');
            $this->belongsTo($table, 'variant_id', 'product_variants');
        });

        $this->tenantTable('expenses', function (Blueprint $table) {
            $this->document($table);
            $table->string('category', 40);
            $table->decimal('amount', 14, 2);
            $table->string('method', 20);
            $table->string('note', 255)->nullable();
        });

        $this->tenantTable('payments', function (Blueprint $table) {
            $table->uuid('journal_entry_id');
            $table->uuid('user_id');
            $table->uuid('client_id')->nullable();
            $table->char('client_hash', 64)->nullable();
            $table->string('direction', 3);
            $table->string('method', 20);
            $table->decimal('amount', 14, 2);
            $table->string('reference', 60)->nullable();
            $table->uuid('customer_id')->nullable();
            $table->uuid('supplier_id')->nullable();
            $table->uuid('sale_id')->nullable();
            $table->uuid('purchase_id')->nullable();
            $table->uuid('expense_id')->nullable();
            $table->timestampTz('occurred_at');
            $table->timestampTz('created_at');
            $table->unique(['tenant_id', 'client_id']);
            $table->index(['tenant_id', 'occurred_at']);
            $table->index(['tenant_id', 'sale_id']);
            $table->foreign('user_id')->references('id')->on('users');
            $this->belongsTo($table, 'journal_entry_id', 'journal_entries');
            $this->belongsTo($table, 'customer_id', 'customers');
            $this->belongsTo($table, 'supplier_id', 'suppliers');
            $this->belongsTo($table, 'sale_id', 'sales');
            $this->belongsTo($table, 'purchase_id', 'purchases');
            $this->belongsTo($table, 'expense_id', 'expenses');
        });

        DB::unprepared(<<<'SQL'
            ALTER TABLE ledger_entries ADD CONSTRAINT one_sided
                CHECK (debit >= 0 AND credit >= 0 AND (debit = 0) <> (credit = 0));
            ALTER TABLE payments ADD CONSTRAINT positive_amount CHECK (amount > 0);
            ALTER TABLE sales ADD CONSTRAINT sale_totals
                CHECK (total = subtotal - item_discount - invoice_discount AND due = total - paid AND due >= 0 AND paid >= 0);
            ALTER TABLE purchases ADD CONSTRAINT purchase_totals
                CHECK (total = subtotal - discount AND due = total - paid AND due >= 0 AND paid >= 0);

            CREATE OR REPLACE FUNCTION assert_journal_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
            DECLARE difference numeric;
            BEGIN
                SELECT coalesce(sum(debit - credit), 0) INTO difference
                FROM ledger_entries WHERE journal_entry_id = NEW.journal_entry_id;
                IF difference <> 0 THEN
                    RAISE EXCEPTION 'Journal entry % is unbalanced by %', NEW.journal_entry_id, difference
                        USING ERRCODE = 'check_violation';
                END IF;
                RETURN NULL;
            END $$;

            CREATE CONSTRAINT TRIGGER journal_balanced AFTER INSERT ON ledger_entries
                DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE PROCEDURE assert_journal_balanced();
        SQL);

        TenantSchema::appendOnly('journal_entries', 'ledger_entries', 'stock_movements', 'payments', 'sale_items', 'purchase_items');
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

    /** Columns shared by numbered business documents. */
    private function document(Blueprint $table): void
    {
        $table->uuid('branch_id');
        $table->uuid('user_id');
        $table->uuid('client_id');
        $table->char('client_hash', 64);
        $table->string('number', 30);
        $table->string('status', 20)->default('posted');
        $table->timestampTz('occurred_at');
        $table->timestampsTz();
        $table->unique(['tenant_id', 'client_id']);
        $table->unique(['tenant_id', 'number']);
        $table->index(['tenant_id', 'occurred_at']);
        $table->foreign('user_id')->references('id')->on('users');
        $this->belongsTo($table, 'branch_id', 'branches');
    }
};
