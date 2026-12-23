<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\HasMany;

class SupportTicket extends PlatformModel
{
    protected function casts(): array
    {
        return ['last_message_at' => 'datetime'];
    }

    public function messages(): HasMany
    {
        return $this->hasMany(SupportMessage::class, 'ticket_id');
    }
}
