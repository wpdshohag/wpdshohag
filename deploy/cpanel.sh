#!/bin/bash
# Deploys DokanOS to a cPanel account as a test site. Safe to run again: secrets are created once and kept.
# Usage: deploy/cpanel.sh hostname
set -euo pipefail

host="${1:?Usage: deploy/cpanel.sh hostname}"
root="$(cd "$(dirname "$0")/.." && pwd)"
api="$root/apps/api"
web="$root/apps/web"
export COMPOSER_ALLOW_SUPERUSER=0 NEXT_TELEMETRY_DISABLED=1 CI=1
for node in /opt/alt/alt-nodejs22/root/usr/bin; do [ -d "$node" ] && PATH="$node:$PATH"; done

echo "== $(date -u +%FT%TZ) deploying $(git -C "$root" rev-parse --short HEAD 2>/dev/null || echo unknown) to $host"
php -r 'exit(extension_loaded("pdo_pgsql") && PHP_VERSION_ID >= 80300 ? 0 : 1);' || { echo "PHP 8.3+ with pdo_pgsql is required."; exit 1; }

for tool in openssl uapi node npm; do command -v "$tool" > /dev/null || { echo "$tool was not found."; exit 1; }; done
echo "PHP $(php -r 'echo PHP_VERSION;'), Node $(node --version)"

# Shared hosts often hide the panel's own Composer, so fetch a pinned one when there is none.
composer="${COMPOSER_BIN:-$(command -v composer || true)}"
if [ -z "$composer" ]; then
    version=2.8.12
    checksum=f446ea719708bb85fcbf4ef18def5d0515f1f9b4d703f6d820c9c1656e10a2f2
    composer="$HOME/.cache/dokanos/composer-$version.phar"
    mkdir -p "$(dirname "$composer")"
    if ! sha256sum --check --status <<< "$checksum  $composer" 2> /dev/null; then
        curl -fsSL "https://getcomposer.org/download/$version/composer.phar" -o "$composer.new"
        sha256sum --check --quiet <<< "$checksum  $composer.new"
        mv "$composer.new" "$composer"
    fi
fi

cd "$api"
php "$composer" install --no-dev --optimize-autoloader --no-interaction --no-progress

if [ ! -f .env ]; then
    # The password is made here and is never printed.
    name="$(whoami)_dokanos"
    password="$(openssl rand -hex 24)"
    call() { # uapi exits 0 on failure, so its answer has to be read.
        local answer; answer="$(uapi --output=json "$@")"
        php -r '$r = json_decode(stream_get_contents(STDIN), true)["result"] ?? []; if (($r["status"] ?? 0) != 1) { fwrite(STDERR, implode("\n", $r["errors"] ?? ["uapi gave no answer"])."\n"); exit(1); }' <<< "$answer"
    }
    call Postgresql create_database name="$name"
    call Postgresql create_user name="$name" password="$password"
    call Postgresql grant_all_privileges user="$name" database="$name"
    umask 077
    cat > .env.new <<ENV
APP_NAME=DokanOS
APP_ENV=staging
APP_KEY=
APP_DEBUG=false
APP_URL=https://$host
LOG_CHANNEL=daily
LOG_LEVEL=warning
DB_CONNECTION=pgsql
DB_HOST=127.0.0.1
DB_PORT=5432
DB_DATABASE=$name
DB_USERNAME=$name
DB_PASSWORD=$password
OTP_DRIVER=screen
SANCTUM_STATEFUL_DOMAINS=$host
SESSION_DRIVER=database
SESSION_SECURE_COOKIE=true
CACHE_STORE=database
QUEUE_CONNECTION=database
MAIL_MAILER=log
ENV
    mv .env.new .env
    umask 022
    php artisan key:generate --force --no-interaction
fi

php artisan config:clear
php artisan migrate --force --no-interaction

cd "$web"
npm ci --no-audit --no-fund
npm run build
rm -rf "$api/public/app.new"
cp -r out "$api/public/app.new"
rm -rf "$api/public/app"
mv "$api/public/app.new" "$api/public/app"
# The host limits the number of files, and the built site needs none of these.
rm -rf node_modules .next out

cd "$api"
php artisan config:cache
php artisan route:cache
echo "== finished"
