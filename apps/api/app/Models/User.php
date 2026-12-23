<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;

class User extends Authenticatable
{
    use HasUuids;

    protected $fillable = ['name', 'phone', 'password', 'language', 'phone_verified_at', 'managed_by', 'must_change_password'];

    protected $attributes = ['managed_by' => null, 'must_change_password' => false];

    protected $hidden = ['password', 'remember_token'];

    protected function casts(): array
    {
        return ['phone_verified_at' => 'datetime', 'password' => 'hashed', 'must_change_password' => 'boolean'];
    }

    public function memberships(): HasMany
    {
        return $this->hasMany(Membership::class);
    }
}
