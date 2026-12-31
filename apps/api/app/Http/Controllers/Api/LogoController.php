<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\DomainRuleException;
use App\Http\Controllers\Controller;
use App\Models\Tenant;
use App\Services\Audit;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** The shop's own logo. The browser and the app make the picture small before they send it. */
class LogoController extends Controller
{
    private const MOST_BYTES = 300 * 1024;

    private const MOST_PIXELS = 1024;

    private const TYPES = [IMAGETYPE_PNG => 'image/png', IMAGETYPE_JPEG => 'image/jpeg', IMAGETYPE_WEBP => 'image/webp'];

    public function __construct(private TenantContext $context) {}

    public function show()
    {
        $logo = DB::table('shop_logos')->where('id', $this->context->tenant()->logo_id)->first();
        abort_if($logo === null, 404);

        return $this->data(['id' => $logo->id, 'image' => "data:{$logo->type};base64,{$logo->image}"]);
    }

    public function store(Request $request, Audit $audit)
    {
        $data = $request->validate(['image' => ['required', 'string']]);
        // About a third longer than the picture. Anything beyond that is not worth decoding.
        $bytes = strlen($data['image']) <= self::MOST_BYTES * 1.4 ? base64_decode($data['image'], true) : false;
        // What the bytes are counts, not what the sender calls them. An SVG can carry scripts, so it is not among the types.
        $size = $bytes ? @getimagesizefromstring($bytes) : false;
        $type = $size ? (self::TYPES[$size[2]] ?? null) : null;
        if (! $type || strlen($bytes) > self::MOST_BYTES || min($size[0], $size[1]) < 1 || max($size[0], $size[1]) > self::MOST_PIXELS) {
            throw new DomainRuleException('logo_unreadable', 'Send a PNG, JPEG or WebP picture of at most 300 KB and 1024 pixels.');
        }

        $id = (string) Str::uuid7();
        DB::transaction(function () use ($id, $type, $bytes, $audit) {
            DB::table('shop_logos')->insert(['id' => $id, 'type' => $type, 'image' => base64_encode($bytes)]);
            $this->replace($id);
            $audit->record('shop.logo_changed', $this->context->tenant());
        });

        return $this->data(['id' => $id], 201);
    }

    public function destroy(Audit $audit)
    {
        DB::transaction(function () use ($audit) {
            if ($this->replace(null)) {
                $audit->record('shop.logo_removed', $this->context->tenant());
            }
        });

        return response()->noContent();
    }

    /** Closed books of the shop follow, so opening them again does not bring an old logo back. */
    private function replace(?string $id): bool
    {
        $tenant = $this->context->tenant();
        // Two changes at once wait for each other here, so none leaves a picture behind that no shop shows.
        Tenant::whereKey($tenant->first_id ?? $tenant->id)->lockForUpdate()->firstOrFail();
        $books = $tenant->allBooks();
        $old = Tenant::whereKey($books)->whereNotNull('logo_id')->pluck('logo_id')->unique();
        Tenant::whereKey($books)->update(['logo_id' => $id]);
        DB::table('shop_logos')->whereIn('id', $old)->delete();

        return $old->isNotEmpty();
    }
}
