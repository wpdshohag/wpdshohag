<?php

use App\Support\TenantSchema;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** Plans and payment, the platform's own staff, support, SMS, notices and VAT. */
return new class extends Migration
{
    private const TRIAL_DAYS = 14;

    public function up(): void
    {
        $this->plans();
        $this->platform();
        $this->billing();
        $this->messages();
        $this->vat();
        $this->startTrials();
    }

    private function plans(): void
    {
        Schema::create('plans', function (Blueprint $table) {
            $table->string('id', 20)->primary();
            $table->string('name_bn', 60);
            $table->string('name_en', 60);
            $table->decimal('monthly_price', 10, 2);
            // Null means no limit.
            $table->unsignedInteger('max_products')->nullable();
            $table->unsignedInteger('max_staff')->nullable();
            $table->unsignedInteger('monthly_sms')->default(0);
            $table->jsonb('features');
            $table->unsignedSmallInteger('position');
            $table->timestampsTz();
        });
        foreach ([
            ['free', 'ফ্রি', 'Free', 0, 200, 1, 0, []],
            ['starter', 'স্টার্টার', 'Starter', 199, 2000, 3, 50, ['auto_reminders']],
            ['business', 'বিজনেস', 'Business', 399, null, 10, 150, ['auto_reminders']],
            ['premium', 'প্রিমিয়াম', 'Premium', 699, null, null, 400, ['auto_reminders']],
        ] as $position => [$id, $bn, $en, $price, $products, $staff, $sms, $features]) {
            DB::table('plans')->insert([
                'id' => $id, 'name_bn' => $bn, 'name_en' => $en, 'monthly_price' => $price, 'max_products' => $products, 'max_staff' => $staff,
                'monthly_sms' => $sms, 'features' => json_encode($features), 'position' => $position, 'created_at' => now(), 'updated_at' => now(),
            ]);
        }
    }

    private function platform(): void
    {
        Schema::create('platform_admins', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('name', 120);
            $table->string('email', 190)->unique();
            $table->string('password');
            $table->boolean('is_active')->default(true);
            $table->timestampTz('last_login_at')->nullable();
            $table->rememberToken();
            $table->timestampsTz();
        });
        Schema::create('platform_events', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('admin_id')->nullable()->constrained('platform_admins');
            $table->foreignUuid('tenant_id')->nullable()->constrained();
            $table->string('action', 60);
            $table->jsonb('data')->nullable();
            $table->string('ip', 45)->nullable();
            $table->timestampTz('created_at')->index();
        });
        TenantSchema::isolateWithPlatform('platform_events');
        TenantSchema::appendOnly('platform_events');
        Schema::create('platform_settings', function (Blueprint $table) {
            $table->string('key', 60)->primary();
            $table->jsonb('value');
            $table->timestampsTz();
        });
        Schema::table('tenants', function (Blueprint $table) {
            $table->foreignUuid('owner_id')->nullable()->constrained('users');
            $table->date('last_used_on')->nullable();
            $table->timestampTz('blocked_at')->nullable();
            $table->string('blocked_reason', 255)->nullable();
        });
    }

    private function billing(): void
    {
        Schema::create('subscriptions', function (Blueprint $table) {
            $table->foreignUuid('tenant_id')->primary()->constrained();
            $table->string('plan_id', 20)->default('free');
            // The price the running time was bought at, so its unused part can be valued when the plan changes.
            $table->decimal('monthly_price', 10, 2)->default(0);
            $table->timestampTz('trial_ends_at')->nullable();
            $table->timestampTz('paid_until')->nullable();
            $table->timestampsTz();
            $table->foreign('plan_id')->references('id')->on('plans');
        });

        Schema::create('subscription_invoices', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained();
            $table->foreignUuid('user_id')->nullable()->constrained();
            $table->string('number', 20)->unique();
            $table->string('plan_id', 20);
            $table->unsignedSmallInteger('months');
            $table->decimal('monthly_price', 10, 2);
            $table->decimal('amount', 12, 2);
            $table->string('status', 20)->default('open');
            $table->timestampTz('period_from')->nullable();
            $table->timestampTz('period_until')->nullable();
            $table->timestampTz('paid_at')->nullable();
            $table->timestampsTz();
            $table->unique(['tenant_id', 'id']);
            $table->index(['tenant_id', 'created_at']);
            $table->index(['status', 'paid_at']);
            $table->foreign('plan_id')->references('id')->on('plans');
        });

        DB::statement('CREATE SEQUENCE subscription_invoice_number OWNED BY subscription_invoices.number');

        Schema::create('subscription_payments', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained();
            $table->uuid('invoice_id');
            $table->string('gateway', 20);
            // Our own name for this attempt at the gateway.
            $table->string('reference', 30)->unique();
            $table->decimal('amount', 12, 2);
            // started, waiting (a person has to look at it), paid, refused, failed
            $table->string('status', 20);
            $table->string('channel', 20)->nullable();
            $table->string('sender', 14)->nullable();
            $table->string('transaction_id', 80)->nullable();
            $table->jsonb('details')->nullable();
            $table->foreignUuid('reviewed_by')->nullable()->constrained('platform_admins');
            $table->timestampTz('reviewed_at')->nullable();
            $table->string('note', 255)->nullable();
            $table->timestampsTz();
            $table->index(['tenant_id', 'created_at']);
            $table->index(['status', 'created_at']);
            $table->foreign(['tenant_id', 'invoice_id'])->references(['tenant_id', 'id'])->on('subscription_invoices');
        });
        // One transfer pays once, whichever shop types its number.
        DB::statement("CREATE UNIQUE INDEX subscription_payment_once ON subscription_payments (gateway, coalesce(channel, ''), transaction_id) WHERE transaction_id IS NOT NULL AND status IN ('waiting', 'paid')");

        TenantSchema::isolateWithPlatform('subscriptions', 'subscription_invoices', 'subscription_payments');
    }

    private function messages(): void
    {
        Schema::create('support_tickets', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained();
            $table->foreignUuid('user_id')->constrained();
            $table->string('subject', 160);
            // open: waits for us. answered: waits for the shop. closed.
            $table->string('status', 20)->default('open');
            $table->timestampTz('last_message_at');
            $table->timestampsTz();
            $table->unique(['tenant_id', 'id']);
            $table->index(['status', 'last_message_at']);
            $table->index(['tenant_id', 'last_message_at']);
        });
        Schema::create('support_messages', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained();
            $table->uuid('ticket_id');
            $table->foreignUuid('user_id')->nullable()->constrained();
            $table->foreignUuid('admin_id')->nullable()->constrained('platform_admins');
            $table->text('body');
            $table->timestampTz('created_at');
            $table->index(['ticket_id', 'created_at']);
            $table->foreign(['tenant_id', 'ticket_id'])->references(['tenant_id', 'id'])->on('support_tickets');
        });

        Schema::create('sms_messages', function (Blueprint $table) {
            $table->uuid('id')->primary();
            // Null for a sign-in code, which belongs to no shop.
            $table->foreignUuid('tenant_id')->nullable()->constrained();
            $table->uuid('customer_id')->nullable();
            $table->foreignUuid('user_id')->nullable()->constrained();
            $table->string('phone', 14);
            $table->string('purpose', 20);
            // Left empty for sign-in codes.
            $table->text('body')->nullable();
            $table->unsignedSmallInteger('parts');
            // sending, sent (the provider accepted it), failed, unknown (no answer came back)
            $table->string('status', 20);
            $table->string('provider', 20);
            $table->string('reference', 80)->nullable();
            $table->string('error', 120)->nullable();
            $table->timestampTz('created_at')->index();
            $table->index(['tenant_id', 'created_at']);
            $table->foreign(['tenant_id', 'customer_id'])->references(['tenant_id', 'id'])->on('customers');
        });
        TenantSchema::isolateWithPlatform('support_tickets', 'support_messages', 'sms_messages');
        TenantSchema::appendOnly('support_messages');

        Schema::create('notices', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained();
            $table->string('kind', 40);
            // The same news is told once.
            $table->string('key', 80);
            $table->string('permission', 40)->nullable();
            $table->jsonb('data')->nullable();
            $table->timestampTz('created_at');
            $table->unique(['tenant_id', 'key']);
            $table->index(['tenant_id', 'created_at']);
        });
        TenantSchema::isolateWithPlatform('notices');
        Schema::table('tenant_user_memberships', fn (Blueprint $table) => $table->timestampTz('notices_seen_at')->nullable());
        Schema::table('tenants', fn (Blueprint $table) => $table->boolean('auto_reminders')->default(false));
    }

    private function vat(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            // Null means the shop does not charge VAT.
            $table->decimal('vat_rate', 5, 2)->nullable();
            $table->string('vat_number', 20)->nullable();
        });
        // Null means the shop's own rate, 0 means exempt.
        Schema::table('products', fn (Blueprint $table) => $table->decimal('vat_rate', 5, 2)->nullable());
        foreach (['sales', 'sale_items', 'sale_returns', 'sale_return_items'] as $name) {
            Schema::table($name, fn (Blueprint $table) => $table->decimal('vat', 14, 2)->default(0));
        }
    }

    /** Shops that were here before plans existed get the same trial as a new one. */
    private function startTrials(): void
    {
        foreach (DB::table('tenants')->pluck('id') as $id) {
            DB::select("SELECT set_config('app.tenant_id', ?, true)", [$id]);
            DB::table('tenants')->where('id', $id)->update([
                'owner_id' => DB::table('tenant_user_memberships')->where('tenant_id', $id)->where('role', 'owner')->value('user_id'),
            ]);
            DB::table('subscriptions')->insert(['tenant_id' => $id, 'trial_ends_at' => now()->addDays(self::TRIAL_DAYS), 'created_at' => now(), 'updated_at' => now()]);
        }
        DB::select("SELECT set_config('app.tenant_id', '', true)");
    }
};
