<?php

namespace App\Services;

use App\Exceptions\DomainRuleException;
use App\Models\Membership;
use App\Models\Tenant;
use App\Support\TenantContext;
use Generator;
use Illuminate\Support\Facades\DB;
use JsonException;

/**
 * A whole shop in one file, and back. Format and limits: apps/docs/backup.md.
 *
 * The file ends with this server's signature. Restoring writes ledger and stock rows directly, so a file that was
 * changed, cut short or made elsewhere is refused before anything is written.
 */
final class ShopBackup
{
    public const FORMAT = 1;

    private const ROWS = 500;

    /** More than any small shop has, and small enough that a prepared file cannot fill the server. */
    private const MOST_BYTES = 1_500_000_000;

    /** Parents before children, because every row must find the rows it points to. */
    public const TABLES = [
        'branches', 'product_categories', 'products', 'product_variants', 'customers', 'suppliers', 'workers',
        'journal_entries', 'ledger_entries', 'inventory', 'stock_movements',
        'sales', 'sale_items', 'purchases', 'purchase_items', 'expenses', 'payments',
        'sale_returns', 'sale_return_items', 'cash_moves', 'cash_counts', 'reminders',
        'stock_lots', 'lot_movements', 'serials', 'instalments', 'purchase_returns', 'purchase_return_items',
        'stock_transfers', 'stock_transfer_items', 'quotes', 'quote_items', 'courier_settlements', 'deliveries',
        'pay_entries', 'attendance', 'document_counters', 'audit_logs',
    ];

    /** Left out on purpose: access, the plan, messages that cost money, and talks with the platform. ShopBooks carries what must stay. */
    public const LEFT_OUT = [
        'tenant_user_memberships', 'subscriptions', 'subscription_invoices', 'subscription_payments', 'support_tickets', 'support_messages',
        'sms_messages', 'notices', 'platform_events', 'assistant_questions', 'shop_days',
    ];

    /** What the shop says about itself. Switches that send records or messages out stay as they are now. */
    private const SETTINGS = ['name', 'business_type', 'phone', 'address', 'currency', 'timezone', 'allow_negative_stock', 'cashier_discount_limit', 'vat_rate', 'vat_number', 'vat_signer_name', 'vat_signer_title'];

    public function __construct(private TenantContext $context, private ShopBooks $books) {}

    /** Writes the open shop to $path, as it stands at one moment. */
    public function write(string $path): void
    {
        $file = gzopen($path, 'wb6') ?: throw new \RuntimeException('The backup file could not be made.');
        try {
            DB::transaction(function () use ($file) {
                // Every table is read as of the same moment, while the tills go on selling.
                if (DB::transactionLevel() === 1) {
                    DB::statement('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
                }
                $tenant = $this->context->tenant();
                $hash = hash_init('sha256', HASH_HMAC, $this->keys()[0]);
                $put = function (array $line) use ($file, $hash) {
                    $text = json_encode($line, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)."\n";
                    hash_update($hash, $text);
                    if (gzwrite($file, $text) !== strlen($text)) {
                        throw new \RuntimeException('The backup file could not be written.');
                    }
                };
                $counts = [];
                foreach (['products', 'customers', 'sales'] as $table) {
                    $counts[$table] = $this->rows($table)->count();
                }
                $put(['dokanos_backup' => self::FORMAT, 'made_at' => now()->toJSON(), 'schema' => $this->schema(), 'shop' => $tenant->only(self::SETTINGS), 'counts' => $counts]);
                foreach (self::TABLES as $table) {
                    $columns = array_values(array_diff(array_keys($this->columns($table)), ['tenant_id']));
                    $put([$table, $columns]);
                    foreach ($this->read($table, $columns) as $row) {
                        $put($row);
                    }
                }
                gzwrite($file, json_encode(['signature' => hash_final($hash)])."\n");
            });
        } finally {
            gzclose($file);
        }
    }

    /** Opens new books with the records of the file. The books in use now are closed, not changed. */
    public function restore(string $path): Tenant
    {
        $this->assertGenuine($path);
        $lines = $this->lines($path);
        $head = $lines->current();
        if ($head['dokanos_backup'] !== self::FORMAT || $head['schema'] > $this->schema()) {
            throw new DomainRuleException('backup_newer', 'This backup was made by a newer version.', 422);
        }
        // Names in the books point to accounts. Someone who does not work here is written as the owner who restores.
        $people = Membership::where('tenant_id', $this->context->tenant()->id)->pluck('user_id')->flip()->all();

        return $this->books->startWith(collect($head['shop'])->only(self::SETTINGS)->all(), function (Tenant $to) use ($lines, $people) {
            // The two sides of an entry may arrive in different groups of rows.
            DB::statement('SET CONSTRAINTS ALL DEFERRED');
            // The old books keep their IDs, so these get new ones. The same step for all keeps their order, which
            // decides the order of lines on a receipt and the mark of a branch on VAT papers.
            $step = random_int(1 << 40, 1 << 48);
            $table = null;
            $rows = [];
            $stored = 0;
            // PostgreSQL knows nothing about these rows yet, and would look up each one by reading the whole shop.
            $learn = function (?string $table) use (&$stored) {
                if ($stored >= self::ROWS) {
                    DB::statement("ANALYZE {$table}");
                }
                $stored = 0;
            };
            $store = function () use (&$table, &$rows, &$stored) {
                $stored += count($rows);
                foreach (array_chunk($rows, $rows ? max(1, min(self::ROWS, intdiv(60_000, count($rows[0])))) : 1) as $part) {
                    DB::table($table)->insert($part);
                }
                $rows = [];
            };
            for ($lines->next(); $lines->valid() && ! isset($lines->current()['signature']); $lines->next()) {
                $line = $lines->current();
                if (is_string($line[0] ?? null) && is_array($line[1] ?? null)) {
                    $store();
                    $learn($table);
                    [$table, $names] = $line;
                    $kinds = $this->columns($table);

                    continue;
                }
                $row = ['tenant_id' => $to->id];
                foreach ($names as $i => $name) {
                    $row[$name] = match ($line[$i] === null ? null : $kinds[$name] ?? null) {
                        'id' => self::shift($line[$i], $step),
                        'person' => isset($people[$line[$i]]) ? $line[$i] : auth()->id(),
                        default => $line[$i],
                    };
                }
                $rows[] = $row;
                if (count($rows) === self::ROWS) {
                    $store();
                }
            }
            $store();
            $learn($table);
            // Finds an unbalanced entry here, where the restore can still be refused as a whole.
            DB::statement('SET CONSTRAINTS ALL IMMEDIATE');
            DB::statement('SET CONSTRAINTS ALL DEFERRED');
        });
    }

    /** Moves the last 62 bits, which are random in every ID we make. */
    public static function shift(string $id, int $step): string
    {
        $hex = str_replace('-', '', $id);
        $low = hexdec(substr($hex, 16, 8)) << 32 | hexdec(substr($hex, 24));
        $mask = (1 << 62) - 1;
        $low = ($low & ~$mask) | ((($low & $mask) + $step) & $mask);
        $hex = substr($hex, 0, 16).sprintf('%016x', $low);

        return implode('-', [substr($hex, 0, 8), substr($hex, 8, 4), substr($hex, 12, 4), substr($hex, 16, 4), substr($hex, 20)]);
    }

    private function rows(string $table)
    {
        return DB::table($table)->where('tenant_id', $this->context->tenant()->id);
    }

    /**
     * A reversal comes after the entry it reverses. Everything else goes by ID, which is the order it was written in.
     *
     * @return Generator<list<mixed>>
     */
    private function read(string $table, array $columns): Generator
    {
        $order = $table === 'journal_entries' ? '(reverses_id IS NOT NULL), created_at, id' : (in_array('id', $columns, true) ? 'id' : 'kind');
        $names = implode(', ', array_map(fn (string $name) => "\"{$name}\"", $columns));
        $tenant = DB::getPdo()->quote($this->context->tenant()->id);
        // A cursor, so a shop with years of sales does not have to fit in memory.
        DB::statement("DECLARE backup_rows NO SCROLL CURSOR FOR SELECT {$names} FROM {$table} WHERE tenant_id = {$tenant} ORDER BY {$order}");
        while ($rows = DB::select('FETCH '.self::ROWS.' FROM backup_rows')) {
            foreach ($rows as $row) {
                yield array_values((array) $row);
            }
        }
        DB::statement('CLOSE backup_rows');
    }

    /**
     * Every column of a table with what its value is: the ID of a record, a person's account, or a plain value.
     * client_id is plain: it is how a device recognises what it already sent.
     *
     * @return array<string, 'id'|'person'|'value'>
     */
    private function columns(string $table): array
    {
        static $known = [];

        return $known[$table] ??= collect(DB::select(<<<'SQL'
            SELECT c.column_name AS name, c.data_type AS type, EXISTS (
                SELECT 1 FROM pg_constraint k JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey)
                WHERE k.contype = 'f' AND k.conrelid = c.table_name::regclass AND k.confrelid = 'users'::regclass AND a.attname = c.column_name
            ) AS person
            FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = ? ORDER BY c.ordinal_position
        SQL, [$table]))->mapWithKeys(fn ($c) => [$c->name => match (true) {
            $c->person => 'person', $c->type === 'uuid' && $c->name !== 'client_id' => 'id', default => 'value',
        }])->all();
    }

    private function schema(): string
    {
        return (string) DB::table('migrations')->max('migration');
    }

    private function assertGenuine(string $path): void
    {
        $keys = $this->keys();
        $hashes = array_map(fn (string $key) => hash_init('sha256', HASH_HMAC, $key), $keys);
        $signature = null;
        foreach ($this->texts($path) as $text) {
            if ($signature !== null) {
                self::refuse();
            }
            if (str_starts_with($text, '{"signature":')) {
                $signature = json_decode($text, true)['signature'] ?? '';

                continue;
            }
            foreach ($hashes as $hash) {
                hash_update($hash, $text);
            }
        }
        foreach ($hashes as $hash) {
            if (is_string($signature) && hash_equals(hash_final($hash), $signature)) {
                return;
            }
        }
        self::refuse();
    }

    /** @return Generator<array<mixed>> */
    private function lines(string $path): Generator
    {
        foreach ($this->texts($path) as $text) {
            try {
                yield json_decode($text, true, 8, JSON_THROW_ON_ERROR);
            } catch (JsonException) {
                self::refuse();
            }
        }
    }

    /** @return Generator<string> */
    private function texts(string $path): Generator
    {
        $file = @gzopen($path, 'rb') ?: self::refuse();
        $read = 0;
        try {
            while (($text = @gzgets($file, 4_000_000)) !== false) {
                $read += strlen($text);
                if ($read > self::MOST_BYTES || ! str_ends_with($text, "\n")) {
                    self::refuse();
                }
                yield $text;
            }
        } finally {
            gzclose($file);
        }
    }

    /** Made from the application's key, so there is no second secret to keep. A key that was replaced still counts. */
    private function keys(): array
    {
        return array_map(fn (string $key) => hash_hmac('sha256', 'dokanos-backup', $key, true), [config('app.key'), ...array_filter(config('app.previous_keys', []))]);
    }

    private static function refuse(): never
    {
        throw new DomainRuleException('backup_unreadable', 'This is not a complete Khatapati backup.', 422);
    }
}
