#!/bin/bash
# Builds the interface for hosts that cannot build it themselves. Commit apps/web first, then the two files this writes.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root/apps/web"
[ -z "$(git status --porcelain .)" ] || { echo "Commit the changes in apps/web first."; exit 1; }

export NEXT_TELEMETRY_DISABLED=1
npm ci --no-audit --no-fund
npm run build
tar --sort=name --owner=0 --group=0 --numeric-owner --mtime=@0 -C out -cf - . | gzip -9n > "$root/deploy/web.tar.gz"
git rev-parse HEAD:apps/web > "$root/deploy/web.tree"
ls -lh "$root/deploy/web.tar.gz"
