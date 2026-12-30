<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class SecurityHeaders
{
    /**
     * Inline scripts are allowed because a static Next.js export carries its page data in them
     * and cannot hold a per-request nonce. Everything else is limited to this origin.
     * The one other address is the site's own new one: a page at the old address asks whether it opens before moving there.
     * Google's addresses are for its sign-in button. It also checks which site it stands on, so the referrer names the site and never the page.
     */
    private const POLICY = "default-src 'self'; script-src 'self' https://accounts.google.com/gsi/client 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' https://accounts.google.com/gsi/style 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://khatapati.floeb.com https://accounts.google.com/gsi/; frame-src 'self' https://accounts.google.com/gsi/; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);
        $response->headers->set('Content-Security-Policy', self::POLICY);
        $response->headers->set('X-Content-Type-Options', 'nosniff');
        $response->headers->set('X-Frame-Options', 'DENY');
        $response->headers->set('Referrer-Policy', 'strict-origin-when-cross-origin');
        if (! app()->isProduction()) {
            $response->headers->set('X-Robots-Tag', 'noindex, nofollow');
        }
        if ($request->isSecure()) {
            $response->headers->set('Strict-Transport-Security', 'max-age=31536000');
        }

        return $response;
    }
}
