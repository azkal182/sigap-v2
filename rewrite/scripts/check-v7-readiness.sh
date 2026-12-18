#!/usr/bin/env bash
set -euo pipefail

# V7 Pre-Cutover Local Readiness Gate
# Runs Rust formatting/lint/unit tests, OpenAPI contract & route parity,
# frontend lint/typecheck/tests/build + zero native <select>, and the V7
# isolated reconciliation + idempotency + post-write rollback drill.

root=$(cd "$(dirname "$0")/../.." && pwd -P)

echo "=== [1/4] Rust fmt, clippy, and unit tests ==="
(
  cd "$root/rewrite/backend"
  cargo fmt --check
  cargo clippy --offline --locked --all-targets -- -D warnings
  cargo test --offline --locked
)

echo "=== [2/4] OpenAPI generated types & 138 route parity ==="
(
  cd "$root/rewrite/openapi"
  pnpm run check
  pnpm run check:routes
)

echo "=== [3/4] Frontend lint, typecheck, tests, build & zero native <select> ==="
(
  cd "$root/rewrite/frontend"
  ./node_modules/.bin/oxlint --deny-warnings
  ./node_modules/.bin/tsc -b --pretty false
  ./node_modules/.bin/vitest run --maxWorkers=2 --testTimeout=15000
  ./node_modules/.bin/vite build
  ! grep -rn "<select" src/
)

echo "=== [4/4] V7 isolated reconciliation, idempotency & post-write rollback drill ==="
bash "$root/rewrite/scripts/check-v7-rehearsal.sh"

echo "=== V7 READINESS GATE PASSED ==="
