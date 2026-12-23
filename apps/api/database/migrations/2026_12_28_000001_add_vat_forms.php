<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** What the government's VAT forms (Mushak 6.2.1, 6.3, 6.7, 6.10 and the return 9.1) need to know. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            // Who signs the VAT papers.
            $table->string('vat_signer_name', 120)->nullable();
            $table->string('vat_signer_title', 80)->nullable();
        });
        foreach (['customers', 'suppliers'] as $name) {
            Schema::table($name, function (Blueprint $table) {
                $table->string('vat_number', 20)->nullable();
                $table->string('national_id', 20)->nullable();
            });
        }

        Schema::table('sales', function (Blueprint $table) {
            // The number of the VAT invoice (6.3). Null when the shop did not charge VAT that day.
            $table->string('vat_invoice_number', 30)->nullable();
            // Name, address and BIN as they stood on the day of the sale. The shop may correct them.
            $table->jsonb('vat_buyer')->nullable();
            // The credit note (6.7) of a cancelled sale.
            $table->string('credit_note_number', 30)->nullable();
            $table->unique(['tenant_id', 'vat_invoice_number']);
        });
        Schema::table('sale_returns', fn (Blueprint $table) => $table->string('credit_note_number', 30)->nullable());
        Schema::table('sale_items', function (Blueprint $table) {
            // The rate of the day, and the amount after the line's share of the bill discount, VAT included.
            $table->decimal('vat_rate', 5, 2)->nullable();
            $table->decimal('net', 14, 2)->nullable();
        });

        Schema::table('purchases', function (Blueprint $table) {
            $table->string('vat_invoice_number', 60)->nullable();
            $table->date('vat_invoice_date')->nullable();
            $table->string('supplier_vat_number', 20)->nullable();
            // VAT inside the bill, and the part of it taken back from the government.
            $table->decimal('vat', 14, 2)->default(0);
            $table->decimal('vat_credit', 14, 2)->default(0);
        });
        Schema::table('purchase_items', function (Blueprint $table) {
            $table->decimal('vat_rate', 5, 2)->nullable();
            $table->decimal('vat', 14, 2)->default(0);
            $table->decimal('vat_credit', 14, 2)->default(0);
        });
        foreach (['purchase_returns', 'purchase_return_items'] as $name) {
            Schema::table($name, fn (Blueprint $table) => $table->decimal('vat_credit', 14, 2)->default(0));
        }
        DB::statement('ALTER TABLE purchase_items ADD CONSTRAINT credit_within_vat CHECK (vat >= 0 AND vat_credit >= 0 AND vat_credit <= vat AND vat <= landed_value)');

        $this->rateOldSales();
    }

    /** Sales that carried VAT before the rate was written on them. Nothing else about them changes. */
    private function rateOldSales(): void
    {
        DB::statement('ALTER TABLE sale_items DISABLE TRIGGER append_only');
        foreach (DB::table('tenants')->whereNotNull('vat_rate')->pluck('vat_rate', 'id') as $id => $rate) {
            DB::select("SELECT set_config('app.tenant_id', ?, true)", [$id]);
            DB::statement(<<<'SQL'
                UPDATE sale_items i SET vat_rate = CASE WHEN i.vat = 0 THEN 0 ELSE coalesce(p.vat_rate, ?::numeric) END,
                    net = round(i.line_total * s.total / nullif(s.subtotal - s.item_discount, 0), 2)
                FROM sale_items o JOIN sales s ON s.id = o.sale_id
                    LEFT JOIN product_variants v ON v.id = o.variant_id LEFT JOIN products p ON p.id = v.product_id
                WHERE i.id = o.id AND s.vat > 0
            SQL, [$rate]);
        }
        DB::select("SELECT set_config('app.tenant_id', '', true)");
        DB::statement('ALTER TABLE sale_items ENABLE TRIGGER append_only');
    }
};
