<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A shop's own logo, for its receipts and screens. The picture stands apart, so that reading a shop does not read it too.
 * It has no shop of its own to check: it is only ever reached through the logo_id of a shop the person may open.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('shop_logos', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('type', 20);
            $table->text('image'); // Base64: small, goes out as it is, and needs no file storage to back up.
            $table->timestampTz('created_at')->useCurrent();
        });
        // Every logo has a new ID, so a device can keep the picture for as long as the ID stays the same.
        Schema::table('tenants', fn (Blueprint $table) => $table->foreignUuid('logo_id')->nullable()->constrained('shop_logos')->nullOnDelete());
    }

    public function down(): void
    {
        Schema::table('tenants', fn (Blueprint $table) => $table->dropConstrainedForeignId('logo_id'));
        Schema::dropIfExists('shop_logos');
    }
};
