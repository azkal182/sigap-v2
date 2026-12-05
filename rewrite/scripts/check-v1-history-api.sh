#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd -P)
export SIGAP_RUNTIME_VERIFIER=verify-v1-history-runtime.mjs
exec bash "$root/scripts/check-v0c.sh"
