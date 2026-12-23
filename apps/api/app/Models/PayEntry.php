<?php

namespace App\Models;

use App\Enums\PaymentMethod;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One line in a worker's pay book: a salary, a commission, a bonus, a deduction or money handed over. */
class PayEntry extends TenantModel
{
    /** What the shop owes a worker, from the lines of their book. */
    public const BALANCE = "coalesce(sum(CASE WHEN kind IN ('salary', 'bonus', 'commission') THEN amount ELSE -amount END), 0)";

    protected function casts(): array
    {
        return ['amount' => 'decimal:2', 'month' => 'date', 'method' => PaymentMethod::class, 'occurred_at' => 'datetime'];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function worker(): BelongsTo
    {
        return $this->belongsTo(Worker::class);
    }
}
