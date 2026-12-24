<?php

namespace App\Models;

use App\Exceptions\DomainRuleException;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\HasApiTokens;
use Laravel\Sanctum\PersonalAccessToken;

class User extends Authenticatable
{
    use HasApiTokens, HasUuids;

    protected $fillable = ['name', 'phone', 'password', 'language', 'phone_verified_at', 'managed_by', 'must_change_password'];

    protected $attributes = ['managed_by' => null, 'must_change_password' => false, 'delete_after' => null, 'google_id' => null, 'google_email' => null];

    protected $hidden = ['password', 'remember_token', 'google_id'];

    protected function casts(): array
    {
        return ['phone_verified_at' => 'datetime', 'password' => 'hashed', 'must_change_password' => 'boolean', 'delete_after' => 'datetime'];
    }

    public function memberships(): HasMany
    {
        return $this->hasMany(Membership::class);
    }

    /** Someone who signed up with Google has none yet, and a few things ask for it. */
    public function mustHavePassword(): void
    {
        if ($this->password === null) {
            throw new DomainRuleException('password_missing', 'Choose a password first.', 409);
        }
    }

    /** Ends every browser session and every phone sign-in, except the one named. */
    public function signOutEverywhere(?string $exceptSession = null, ?PersonalAccessToken $exceptToken = null): void
    {
        DB::table('sessions')->where('user_id', $this->id)->when($exceptSession, fn ($q, $id) => $q->where('id', '<>', $id))->delete();
        $this->tokens()->when($exceptToken, fn ($q, $token) => $q->whereKeyNot($token->getKey()))->delete();
    }
}
