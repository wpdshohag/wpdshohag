#!/bin/bash
# Deploys Khatapati to a cPanel account as a test site. Safe to run again: secrets are created once and kept.
# Usage: deploy/cpanel.sh hostname [older hostname]...
# Older names of the site must point at the same folder. They keep answering, for phones that still hold unsent sales or an older app.
set -euo pipefail

host="${1:?Usage: deploy/cpanel.sh hostname [older hostname]...}"
hosts="$(IFS=,; echo "$*")"
root="$(cd "$(dirname "$0")/.." && pwd)"
api="$root/apps/api"
web="$root/apps/web"
export COMPOSER_ALLOW_SUPERUSER=0

echo "== $(date -u +%FT%TZ) deploying $(git -C "$root" rev-parse --short HEAD 2>/dev/null || echo unknown) to $host"
php -r 'exit(extension_loaded("pdo_pgsql") && PHP_VERSION_ID >= 80300 ? 0 : 1);' || { echo "PHP 8.3+ with pdo_pgsql is required."; exit 1; }

for tool in openssl uapi; do command -v "$tool" > /dev/null || { echo "$tool was not found."; exit 1; }; done
if [ "$(git -C "$root" rev-parse HEAD:apps/web)" != "$(cat "$root/deploy/web.tree")" ]; then
    echo "deploy/web.tar.gz is older than apps/web. Run deploy/build-web.sh and commit the result."; exit 1
fi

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
php "$composer" install --no-dev --optimize-autoloader --no-interaction --no-progress --no-ansi --quiet

if [ ! -f .env ]; then
    # The password is made here and is never printed.
    # The panel does not allow a user named like a database.
    name="$(whoami)_dokanos"
    user="$(whoami)_dokanosapp"
    password="$(openssl rand -hex 24)"
    call() { # uapi exits 0 on failure, so its answer has to be read.
        local answer; answer="$(uapi --output=json "$@" 2> /dev/null)"
        php -r '$r = json_decode(stream_get_contents(STDIN), true)["result"] ?? []; if (($r["status"] ?? 0) != 1) { fwrite(STDERR, implode("\n", $r["errors"] ?? ["uapi gave no answer"])."\n"); exit(1); }' <<< "$answer"
    }
    # A run that stopped halfway leaves the database or the user behind, so reuse them.
    has() { uapi --output=json Postgresql "$1" 2> /dev/null | grep -qF "\"$2\""; }
    has list_databases "$name" || call Postgresql create_database name="$name"
    if has list_users "$user"; then
        call Postgresql set_password user="$user" password="$password"
    else
        call Postgresql create_user name="$user" password="$password"
    fi
    call Postgresql grant_all_privileges user="$user" database="$name"
    umask 077
    cat > .env.new <<ENV
APP_NAME=Khatapati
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
DB_USERNAME=$user
DB_PASSWORD=$password
OTP_DRIVER=screen
SANCTUM_STATEFUL_DOMAINS=$hosts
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

# The name and the addresses may change later. The rest of .env, with its secrets, is never touched.
cp -p .env .env.new
sed -i -e "s|^APP_NAME=.*|APP_NAME=Khatapati|" -e "s|^APP_URL=.*|APP_URL=https://$host|" -e "s|^SANCTUM_STATEFUL_DOMAINS=.*|SANCTUM_STATEFUL_DOMAINS=$hosts|" .env.new
mv .env.new .env

php artisan config:clear
php artisan migrate --force --no-interaction

# The host has too little memory to build the interface, so deploy/build-web.sh is run beforehand.
rm -rf "$api/public/app.new"
mkdir "$api/public/app.new"
tar -xzf "$root/deploy/web.tar.gz" -C "$api/public/app.new"
cp "$root/deploy/khatapati.apk" "$api/public/app.new/khatapati.apk"
cp "$root/deploy/khatapati.apk" "$api/public/app.new/dokanos.apk" # The name in links given out before.
[ ! -f "$root/deploy/dokanos-app.apk" ] || cp "$root/deploy/dokanos-app.apk" "$api/public/app.new/dokanos-app.apk"
rm -rf "$api/public/app"
mv "$api/public/app.new" "$api/public/app"
rm -rf "$web/node_modules" "$web/.next" "$web/out"

cd "$api"
# The app opens without an address bar only when the site names the key that signed it. This one signs the test APK.
fingerprint="$(cat "$root/apps/android/test-key.sha256")"
grep -q '^ANDROID_FINGERPRINTS=' .env || printf '\nANDROID_FINGERPRINTS=%s\n' "$fingerprint" >> .env

php artisan config:cache
php artisan route:cache
php artisan dokanos:check --no-interaction
php artisan dokanos:demo --oldest --no-interaction
php artisan dokanos:admin-link "$HOME/dokanos-admin-link.txt" --no-interaction
php artisan dokanos:review-account "$HOME/khatapati-play-review.txt" --no-interaction
echo "== finished"
