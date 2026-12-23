<?php

namespace App\Http\Controllers\Api;

use App\Enums\Permission;
use App\Http\Controllers\Controller;
use App\Models\Membership;
use App\Models\Notice;
use App\Services\DailyNews;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;

class NoticeController extends Controller
{
    public function __construct(private TenantContext $context) {}

    public function index(Request $request, DailyNews $news)
    {
        // A host without a scheduler still gets the day's news, from the first person who opens the app.
        $tenant = $this->context->tenant();
        if (Cache::add("news:{$tenant->id}:".now($tenant->timezone)->toDateString(), true, now()->addHours(2))) {
            $news->gather();
        }
        $seen = $this->member($request)->notices_seen_at;
        $visible = fn () => Notice::where('tenant_id', $tenant->id)
            ->where(fn ($q) => $q->whereNull('permission')->orWhereIn('permission', array_column(array_filter(Permission::cases(), $this->context->can(...)), 'value')));

        return response()->json([
            'data' => $visible()->latest('created_at')->orderByDesc('id')->limit(50)->get()
                ->map(fn (Notice $n) => $n->only('id', 'kind', 'data', 'created_at') + ['is_new' => ! $seen || $n->created_at > $seen]),
            'meta' => ['new' => $visible()->when($seen, fn ($q) => $q->where('created_at', '>', $seen))->count()],
        ]);
    }

    public function seen(Request $request)
    {
        $this->member($request)->forceFill(['notices_seen_at' => now()])->save();

        return response()->noContent();
    }

    private function member(Request $request): Membership
    {
        return Membership::where('tenant_id', $this->context->tenant()->id)->where('user_id', $request->user()->id)->firstOrFail();
    }
}
