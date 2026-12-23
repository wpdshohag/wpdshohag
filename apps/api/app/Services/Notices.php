<?php

namespace App\Services;

use App\Models\Notice;
use App\Support\TenantContext;
use Illuminate\Support\Facades\DB;

/** News for the people of a shop. Each piece of news is told once, whoever or whatever notices it first. */
final class Notices
{
    /** @param array<string, mixed> $data */
    public function tell(string $tenantId, string $kind, string $key, array $data = [], ?string $permission = null): void
    {
        // Called for the open shop and also by the platform, so it opens the row security itself.
        TenantContext::asPlatform(fn () => DB::table('notices')->insertOrIgnore([
            'id' => (new Notice)->newUniqueId(), 'tenant_id' => $tenantId, 'kind' => $kind, 'key' => "{$kind}:{$key}",
            'permission' => $permission, 'data' => $data ? json_encode($data, JSON_THROW_ON_ERROR) : null, 'created_at' => now(),
        ]));
    }
}
