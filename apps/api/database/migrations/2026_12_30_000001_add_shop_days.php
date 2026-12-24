<?php

use App\Support\TenantContext;
use App\Support\TenantSchema;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** One row for each day a shop opened Khatapati, so the platform can see how many really use it. It says nothing of what they did. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('shop_days', function (Blueprint $table) {
            $table->foreignUuid('tenant_id')->constrained();
            $table->date('day')->index();
            $table->primary(['tenant_id', 'day']);
        });
        TenantSchema::isolateWithPlatform('shop_days');

        // Counting starts today. Shops that were already in today would otherwise be missed until tomorrow.
        TenantContext::asPlatform(fn () => DB::insert(
            'INSERT INTO shop_days (tenant_id, day) SELECT id, last_used_on FROM tenants WHERE last_used_on = ?', [now('Asia/Dhaka')->toDateString()],
        ));
    }
};
