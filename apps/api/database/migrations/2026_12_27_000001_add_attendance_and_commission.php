<?php

use App\Support\TenantSchema;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** Who came to work, and who sold what for a share of it. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('workers', function (Blueprint $table) {
            // The share of their sales, in percent. Null earns none.
            $table->decimal('commission_rate', 5, 2)->nullable();
            // The login of the same person, if they have one.
            $table->foreignUuid('user_id')->nullable()->constrained();
            $table->unique(['tenant_id', 'user_id']);
        });
        DB::statement('ALTER TABLE workers ADD CONSTRAINT commission_is_a_share CHECK (commission_rate > 0 AND commission_rate <= 100)');

        Schema::table('sales', function (Blueprint $table) {
            // The rate stays with the sale, so a new rate never changes what was already earned.
            $table->uuid('worker_id')->nullable();
            $table->decimal('commission_rate', 5, 2)->nullable();
            $table->foreign(['tenant_id', 'worker_id'])->references(['tenant_id', 'id'])->on('workers');
        });
        DB::statement('CREATE INDEX sales_by_worker ON sales (tenant_id, worker_id) WHERE worker_id IS NOT NULL');

        Schema::create('attendance', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('tenant_id')->constrained();
            $table->uuid('worker_id');
            $table->date('day');
            // present, half, leave or absent. A day without a mark is unknown and costs nobody anything.
            $table->string('status', 10);
            $table->foreignUuid('user_id')->constrained();
            $table->timestampsTz();
            $table->unique(['tenant_id', 'id']);
            $table->unique(['tenant_id', 'worker_id', 'day']);
            $table->index(['tenant_id', 'day']);
            $table->foreign(['tenant_id', 'worker_id'])->references(['tenant_id', 'id'])->on('workers');
        });
        TenantSchema::isolate('attendance');
    }
};
