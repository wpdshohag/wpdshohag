<?php

namespace App\Services;

use App\Models\PlatformEvent;
use App\Support\TenantContext;

/** What the platform's staff did. Rows cannot be changed or removed. */
final class PlatformLog
{
    /** @param array<string, mixed> $data */
    public function record(string $action, ?string $tenantId = null, array $data = []): void
    {
        TenantContext::asPlatform(fn () => PlatformEvent::create(['admin_id' => auth('platform')->id(), 'tenant_id' => $tenantId, 'action' => $action, 'data' => $data ?: null, 'ip' => request()->ip()]));
    }
}
