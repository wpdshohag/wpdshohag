<?php

namespace App\Models;

class Notice extends PlatformModel
{
    public const UPDATED_AT = null;

    protected function casts(): array
    {
        return ['data' => 'array'];
    }
}
