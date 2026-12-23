<?php

namespace App\Models;

class AssistantQuestion extends TenantModel
{
    protected function casts(): array
    {
        return ['sources' => 'array'];
    }
}
