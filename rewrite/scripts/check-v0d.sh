#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd -P)
# Reuse the synthetic PostgreSQL setup while keeping V0d assertions separate.
export SIGAP_RUNTIME_VERIFIER=verify-v0d-runtime.mjs
exec bash "$root/scripts/check-v0c.sh"
