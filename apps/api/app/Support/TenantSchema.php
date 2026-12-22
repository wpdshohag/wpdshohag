<?php

namespace App\Support;

use Illuminate\Support\Facades\DB;

/** Migration helpers that add database-level protection to tenant tables. */
final class TenantSchema
{
    /** FORCE makes the policy apply to the table owner too, so one database role is enough. */
    public static function isolate(string ...$tables): void
    {
        foreach ($tables as $table) {
            DB::unprepared(<<<SQL
                ALTER TABLE {$table} ENABLE ROW LEVEL SECURITY;
                ALTER TABLE {$table} FORCE ROW LEVEL SECURITY;
                CREATE POLICY tenant_isolation ON {$table}
                    USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
                    WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
            SQL);
        }
    }

    public static function appendOnly(string ...$tables): void
    {
        foreach ($tables as $table) {
            DB::unprepared("CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON {$table} FOR EACH ROW EXECUTE PROCEDURE forbid_change();");
        }
    }
}
