<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Starting afresh. A shop that starts again, or brings back a backup, gets new books. The old ones are closed and
 * kept whole, because financial records are never erased.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            // The first books of the same shop. Null for a shop that never started again.
            $table->foreignUuid('first_id')->nullable()->index()->constrained('tenants');
            // Set while other books of the shop are the open ones.
            $table->timestampTz('archived_at')->nullable();
        });

        // The plan, its bills and the talks with support belong to the shop, so they move to whichever books are open.
        $this->moveTogether('subscription_payments', 'invoice_id', 'subscription_invoices');
        $this->moveTogether('support_messages', 'ticket_id', 'support_tickets');
        DB::unprepared(<<<'SQL'
            CREATE OR REPLACE FUNCTION forbid_change_except_books() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
                IF TG_OP = 'UPDATE' AND to_jsonb(NEW) - 'tenant_id' = to_jsonb(OLD) - 'tenant_id' THEN
                    RETURN NEW;
                END IF;
                RAISE EXCEPTION '% rows are append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
            END $$;
            DROP TRIGGER append_only ON support_messages;
            CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON support_messages FOR EACH ROW EXECUTE PROCEDURE forbid_change_except_books();
        SQL);
    }

    private function moveTogether(string $child, string $column, string $parent): void
    {
        Schema::table($child, function (Blueprint $table) use ($column, $parent) {
            $table->dropForeign(['tenant_id', $column]);
            $table->foreign(['tenant_id', $column])->references(['tenant_id', 'id'])->on($parent)->cascadeOnUpdate();
        });
    }
};
