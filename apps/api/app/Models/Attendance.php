<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One person's mark for one day. */
class Attendance extends TenantModel
{
    public const STATUSES = ['present', 'half', 'leave', 'absent'];

    protected $table = 'attendance';

    protected function casts(): array
    {
        return ['day' => 'date:Y-m-d'];
    }

    public function worker(): BelongsTo
    {
        return $this->belongsTo(Worker::class);
    }
}
