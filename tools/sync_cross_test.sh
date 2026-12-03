#!/usr/bin/env bash
# #177/AK2 (docs/UMBAUPLAN-TAURI.md, M10): cross test of the sync. The Flutter app (app/tool/sync_cross_test.dart) and the
# new app (packages/sync/cross/sync-cross.step.ts) take turns on the same cloud, an InMemoryProvider handed over as a
# file in a temporary folder: Flutter starts (1), the new app takes over and changes (2), Flutter changes too (3), the
# new app (4) and Flutter (5) end with the same library. Libraries in memory, never the real library or a real account.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
dir="$(mktemp -d "${TMPDIR:-/tmp}/wp-sync-cross.XXXXXX")"
trap 'rm -rf "$dir"' EXIT
export WP_SYNC_CROSS_DIR="$dir"
for step in 1 2 3 4 5; do
  export WP_SYNC_CROSS_STEP="$step"
  if (( step % 2 == 1 )); then
    (cd "$root/app" && flutter test --no-pub --reporter failures-only tool/sync_cross_test.dart)
  else
    (cd "$root" && pnpm exec vitest run --silent --config packages/sync/cross/vitest.config.ts)
  fi
done
cmp -s "$dir/summary-4.json" "$dir/summary-5.json" || python3 - "$dir" <<'PY'
import json, sys
d = sys.argv[1]
a, b = (json.load(open(f"{d}/summary-{n}.json")) for n in (4, 5))
sys.exit(0 if a == b else "sync_cross_test: the libraries differ at the end")
PY
echo "sync_cross_test: passed, both apps end with the same library"
