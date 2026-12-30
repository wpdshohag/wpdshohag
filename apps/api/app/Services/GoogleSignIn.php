<?php

namespace App\Services;

use App\Exceptions\DomainRuleException;
use App\Models\PlatformSetting;
use Firebase\JWT\JWK;
use Firebase\JWT\JWT;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/**
 * Checks who Google says a person is. Google signs that statement (an ID token), and it counts only when it was made for
 * our client ID, is still fresh, and carries the random word this browser or phone sent along.
 *
 * Google knows an account by "sub". The email can change hands, so it is only shown, never used to find anyone.
 */
final class GoogleSignIn
{
    public const SETTING = 'google_sign_in';

    private const KEYS = 'https://www.googleapis.com/oauth2/v3/certs';

    private const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

    /** @return array{client_id: string, android: bool}|null */
    public static function settings(): ?array
    {
        return PlatformSetting::read(self::SETTING);
    }

    /** @return array{id: string, email: ?string, name: ?string} */
    public function identify(string $credential, string $nonce): array
    {
        $client = self::settings()['client_id'] ?? throw new DomainRuleException('google_off', 'Signing in with Google is not set up.', 409);
        JWT::$leeway = 60;
        try {
            $claims = JWT::decode($credential, JWK::parseKeySet($this->keys($credential), 'RS256'));
        } catch (ConnectionException|RequestException) {
            throw new DomainRuleException('google_unreachable', 'Google did not answer.', 503);
        } catch (\UnexpectedValueException|\DomainException|\InvalidArgumentException|\TypeError) {
            throw $this->refused();
        }
        if (($claims->aud ?? null) !== $client || ! in_array($claims->iss ?? null, self::ISSUERS, true) || ! isset($claims->exp)
            || ! is_string($claims->sub ?? null) || $claims->sub === '' || ! is_string($claims->nonce ?? null) || ! hash_equals($claims->nonce, $nonce)) {
            throw $this->refused();
        }

        return ['id' => $claims->sub, 'email' => $claims->email ?? null, 'name' => $claims->name ?? null];
    }

    /** Google changes its keys every few days, so a key that is not known yet is worth one more look, but not for every made-up token. */
    private function keys(string $credential): array
    {
        $keys = Cache::remember('google.keys', now()->addHours(6), $this->fetch(...));
        $wanted = json_decode(JWT::urlsafeB64Decode(explode('.', $credential)[0]))?->kid ?? null;
        if (! in_array($wanted, array_column($keys['keys'], 'kid'), true) && Cache::add('google.keys.looked', true, now()->addMinute())) {
            Cache::put('google.keys', $keys = $this->fetch(), now()->addHours(6));
        }

        return $keys;
    }

    private function fetch(): array
    {
        return Http::timeout(8)->retry(2, 200)->get(self::KEYS)->throw()->json();
    }

    private function refused(): DomainRuleException
    {
        return new DomainRuleException('google_failed', 'Google could not confirm this account.');
    }
}
