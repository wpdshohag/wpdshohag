<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** A person may sign in with a Google account as well. Someone who signed up that way has no password until they choose one. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('google_id', 255)->nullable()->unique();
            $table->string('google_email', 255)->nullable();
            $table->string('password')->nullable()->change();
        });
    }

    public function down(): void
    {
        // Nobody can type this, so a reset by SMS is the way back in.
        DB::table('users')->whereNull('password')->update(['password' => '!']);
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn(['google_id', 'google_email']);
            $table->string('password')->nullable(false)->change();
        });
    }
};
