<?php

namespace App\Services;

use App\Exceptions\DomainRuleException;
use App\Models\TenantModel;
use App\Support\TenantContext;
use Illuminate\Support\Facades\DB;

/** Idempotency and numbering shared by every money document. */
final class Documents
{
    public function __construct(private TenantContext $context) {}

    /**
     * Runs $create once per client ID, inside a transaction. A repeat with the same content returns the first
     * record; the same ID with different content is refused.
     *
     * @template T of TenantModel
     *
     * @param  class-string<T>  $model
     * @param  array<string, mixed>  $payload
     * @param  callable(string $hash): T  $create
     * @return T
     */
    public function once(string $model, string $clientId, array $payload, callable $create): TenantModel
    {
        $hash = hash('sha256', json_encode(self::canonical($payload), JSON_THROW_ON_ERROR));

        return DB::transaction(function () use ($model, $clientId, $hash, $create) {
            DB::select('SELECT pg_advisory_xact_lock(hashtext(?))', [$this->context->tenant()->id.$model.$clientId]);

            $existing = $model::query()->where('client_id', $clientId)->first();
            if ($existing) {
                if (! hash_equals($existing->client_hash, $hash)) {
                    throw new DomainRuleException('idempotency_conflict', 'This request ID was already used with different content.', 409);
                }

                return $existing;
            }

            return $create($hash);
        });
    }

    public function nextNumber(string $kind, string $prefix): string
    {
        $row = DB::selectOne(<<<'SQL'
            INSERT INTO document_counters (tenant_id, kind, last_number) VALUES (?, ?, 1)
            ON CONFLICT (tenant_id, kind) DO UPDATE SET last_number = document_counters.last_number + 1
            RETURNING last_number
        SQL, [$this->context->tenant()->id, $kind]);

        return sprintf('%s-%05d', $prefix, $row->last_number);
    }

    private static function canonical(mixed $value): mixed
    {
        if (is_array($value)) {
            if (! array_is_list($value)) {
                ksort($value);
            }

            return array_map(self::canonical(...), $value);
        }

        return $value === null ? null : (string) $value;
    }
}
