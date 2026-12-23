<?php

use App\Support\TenantSchema;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** Accounts, shops and access. Kept compatible with PostgreSQL 10. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('users', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('name', 120);
            $table->string('phone', 14)->unique();
            $table->timestampTz('phone_verified_at')->nullable();
            $table->string('password');
            $table->string('language', 2)->default('bn');
            $table->rememberToken();
            $table->timestampsTz();
        });

        Schema::create('sessions', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->uuid('user_id')->nullable()->index();
            $table->string('ip_address', 45)->nullable();
            $table->text('user_agent')->nullable();
            $table->longText('payload');
            $table->integer('last_activity')->index();
        });

        Schema::create('otp_codes', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('phone', 14);
            $table->string('purpose', 20);
            $table->string('code_hash');
            $table->unsignedSmallInteger('attempts')->default(0);
            $table->timestampTz('expires_at');
            $table->timestampTz('consumed_at')->nullable();
            $table->timestampsTz();
            $table->index(['phone', 'purpose', 'created_at']);
        });

        Schema::create('tenants', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('name', 120);
            $table->string('business_type', 30);
            $table->string('phone', 14)->nullable();
            $table->string('address', 255)->nullable();
            $table->char('currency', 3)->default('BDT');
            $table->string('timezone', 40)->default('Asia/Dhaka');
            $table->boolean('allow_negative_stock')->default(false);
            $table->decimal('cashier_discount_limit', 5, 2)->default(5);
            $table->timestampsTz();
        });

        Schema::create('branches', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained();
            $table->string('name', 80);
            $table->boolean('is_main')->default(false);
            $table->timestampsTz();
            $table->unique(['tenant_id', 'id']);
        });

        Schema::create('tenant_user_memberships', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained();
            $table->foreignUuid('user_id')->constrained();
            $table->string('role', 30);
            $table->boolean('is_active')->default(true);
            $table->timestampsTz();
            $table->unique(['tenant_id', 'user_id']);
            $table->index('user_id');
        });

        Schema::create('document_counters', function (Blueprint $table) {
            $table->foreignUuid('tenant_id')->constrained();
            $table->string('kind', 20);
            $table->unsignedBigInteger('last_number')->default(0);
            $table->primary(['tenant_id', 'kind']);
        });

        Schema::create('audit_logs', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained();
            $table->foreignUuid('user_id')->nullable()->constrained();
            $table->string('action', 60);
            $table->string('subject_type', 40)->nullable();
            $table->uuid('subject_id')->nullable();
            $table->jsonb('data')->nullable();
            $table->string('ip', 45)->nullable();
            $table->timestampTz('created_at');
            $table->index(['tenant_id', 'created_at']);
        });

        DB::unprepared(<<<'SQL'
            CREATE OR REPLACE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
                RAISE EXCEPTION '% rows are append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
            END $$;
        SQL);

        TenantSchema::isolate('branches', 'document_counters', 'audit_logs');
        TenantSchema::appendOnly('audit_logs');

        // A signed-in user may also list their own memberships before a shop is selected.
        TenantSchema::isolate('tenant_user_memberships');
        DB::unprepared(<<<'SQL'
            CREATE POLICY own_memberships ON tenant_user_memberships FOR SELECT
            USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
        SQL);
    }
};
