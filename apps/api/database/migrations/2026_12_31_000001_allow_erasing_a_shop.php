<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The platform may erase one whole shop for good. Within a shop nothing changes: its records still cannot be edited or
 * removed. The database lets append-only rows go only in a transaction that names their shop, and only ShopEraser does.
 */
return new class extends Migration
{
    public function up(): void
    {
        // The row of an erased shop stays without anything about it, because the platform's own bills and log point to it.
        Schema::table('tenants', fn (Blueprint $table) => $table->timestampTz('erased_at')->nullable());

        DB::unprepared(<<<'SQL'
            CREATE OR REPLACE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
                IF TG_OP = 'DELETE' AND TG_TABLE_NAME <> 'platform_events' THEN
                    IF OLD.tenant_id::text = current_setting('app.erase_shop', true) THEN
                        RETURN OLD;
                    END IF;
                END IF;
                RAISE EXCEPTION '% rows are append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
            END $$;
            CREATE OR REPLACE FUNCTION forbid_change_except_books() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
                IF TG_OP = 'UPDATE' THEN
                    IF to_jsonb(NEW) - 'tenant_id' = to_jsonb(OLD) - 'tenant_id' THEN
                        RETURN NEW;
                    END IF;
                ELSIF OLD.tenant_id::text = current_setting('app.erase_shop', true) THEN
                    RETURN OLD;
                END IF;
                RAISE EXCEPTION '% rows are append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
            END $$;
        SQL);
    }
};
