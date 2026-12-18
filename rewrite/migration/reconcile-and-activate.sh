#!/usr/bin/env bash
# Idempotent pre-cutover reconciliation & activation runner.
# Usage:
#   bash rewrite/migration/reconcile-and-activate.sh --test [--manifest <path>] [--preset final-putra-cutover]
#   bash rewrite/migration/reconcile-and-activate.sh --local [--manifest <path>] [--preset final-putra-cutover]
set -euo pipefail
umask 077

root=$(cd "$(dirname "$0")/../.." && pwd -P)
mode=''
manifest_path=''
preset=''

while [ "$#" -gt 0 ]; do
  case "$1" in
    --test|--local)
      [ -z "$mode" ] || { printf 'Specify only one mode: --test or --local\n' >&2; exit 2; }
      mode="$1"
      shift
      ;;
    --manifest)
      [ "$#" -ge 2 ] || { printf 'Missing value for --manifest\n' >&2; exit 2; }
      manifest_path="$2"
      shift 2
      ;;
    --preset)
      [ "$#" -ge 2 ] || { printf 'Missing value for --preset\n' >&2; exit 2; }
      preset="$2"
      shift 2
      ;;
    *)
      printf 'Usage: %s --test|--local [--manifest <path>] [--preset final-putra-cutover]\n' "$0" >&2
      exit 2
      ;;
  esac
done

[ -n "$mode" ] || { printf 'Usage: %s --test|--local [--manifest <path>] [--preset final-putra-cutover]\n' "$0" >&2; exit 2; }

if [ -n "$preset" ] && [ "$preset" != "final-putra-cutover" ]; then
  printf 'Unsupported preset: %s (expected: final-putra-cutover)\n' "$preset" >&2
  exit 2
fi

if [ -n "$manifest_path" ] && [ ! -f "$manifest_path" ]; then
  printf 'Manifest file not found: %s\n' "$manifest_path" >&2
  exit 1
fi

manifest_b64=$(python3 - "$manifest_path" "$preset" <<'PY'
import base64
import json
import sys

path, preset = sys.argv[1], sys.argv[2]
if path:
    with open(path, "r", encoding="utf-8") as f:
        data = json.load(f)
else:
    data = {
        "version": 1,
        "autoOnboardSingleGroupActiveTeachers": True,
        "applyFinalPutraCutoverRules": preset == "final-putra-cutover",
        "accounts": [],
    }

if preset == "final-putra-cutover":
    data["applyFinalPutraCutoverRules"] = True

if not isinstance(data, dict) or data.get("version") != 1:
    raise SystemExit("Manifest error: version must be 1")
if not isinstance(data.get("autoOnboardSingleGroupActiveTeachers", True), bool):
    raise SystemExit("Manifest error: autoOnboardSingleGroupActiveTeachers must be boolean")
if not isinstance(data.get("applyFinalPutraCutoverRules", False), bool):
    raise SystemExit("Manifest error: applyFinalPutraCutoverRules must be boolean")
accounts = data.get("accounts", [])
if not isinstance(accounts, list):
    raise SystemExit("Manifest error: accounts must be an array")

seen_keys = set()
for idx, item in enumerate(accounts):
    if not isinstance(item, dict):
        raise SystemExit(f"Manifest error: accounts[{idx}] must be an object")
    match_by = item.get("matchBy")
    identifier = item.get("identifier")
    if match_by not in ("id", "legacyId", "username") or not isinstance(identifier, str) or not identifier:
        raise SystemExit(f"Manifest error: accounts[{idx}] requires valid matchBy and identifier")
    key = (match_by, identifier)
    if key in seen_keys:
        raise SystemExit(f"Manifest error: duplicate entry at accounts[{idx}]")
    seen_keys.add(key)
    if not isinstance(item.get("enable"), bool):
        raise SystemExit(f"Manifest error: accounts[{idx}].enable must be boolean")
    groups = item.get("groupScopes", [])
    if not isinstance(groups, list) or any(g not in ("PUTRA", "PUTRI") for g in groups):
        raise SystemExit(f"Manifest error: accounts[{idx}].groupScopes invalid")
    if not isinstance(item.get("allDormitories", False), bool):
        raise SystemExit(f"Manifest error: accounts[{idx}].allDormitories must be boolean")
    for list_key in ("dormitoryNames", "dormitoryIds"):
        val = item.get(list_key, [])
        if not isinstance(val, list) or any(not isinstance(x, str) for x in val):
            raise SystemExit(f"Manifest error: accounts[{idx}].{list_key} must be string array")

encoded = base64.b64encode(json.dumps(data, separators=(",", ":")).encode("utf-8")).decode("ascii")
print(encoded)
PY
)

work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-reconcile.XXXXXX")
test_cid=''
cleanup() {
  [ -n "$test_cid" ] && docker rm -f "$test_cid" >/dev/null 2>&1 || true
  rm -rf -- "$work"
}
trap cleanup EXIT

preview=$(docker compose -f "$root/rewrite/compose.yaml" --project-directory "$root/rewrite" ps -q db-rewrite)
[ -n "$preview" ] || { printf 'Preview database (db-rewrite) not running.\n' >&2; exit 1; }
project=$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.project" }}' "$preview")
service=$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.service" }}' "$preview")
port=$(docker port "$preview" 5432/tcp)
[ "$project" = sigap-rewrite-local ] && [ "$service" = db-rewrite ] && [ "$port" = 127.0.0.1:55432 ] || {
  printf 'Unexpected preview target.\n' >&2
  exit 1
}

if [ "$mode" = "--local" ]; then
  backup_dir="$root/rewrite/.local-backups"
  mkdir -p -m 700 "$backup_dir"
  chmod 700 "$backup_dir"
  backup_path=$(mktemp "$backup_dir/reconcile-before.XXXXXXXX.dump")
else
  backup_path="$work/preview.dump"
fi

docker exec "$preview" pg_dump -U sigap_rewrite_dev -d sigap_rewrite_dev -Fc --no-owner --no-privileges > "$backup_path" || {
  printf 'Preview backup failed.\n' >&2
  exit 1
}

test_cid=$(docker run -d --rm --network none \
  --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=512m \
  -e POSTGRES_USER=sigap_test -e POSTGRES_DB=sigap_test -e POSTGRES_HOST_AUTH_METHOD=trust \
  postgres:16)
for _ in $(seq 1 60); do
  docker exec "$test_cid" pg_isready -h 127.0.0.1 -U sigap_test -d sigap_test >/dev/null 2>&1 && break
  sleep 0.5
done

docker exec -i "$test_cid" pg_restore -U sigap_test -d sigap_test --no-owner --no-privileges < "$backup_path" >"$work/restore.out" 2>"$work/restore.err" || {
  printf 'Isolated backup restore verification failed.\n' >&2
  exit 1
}

echo "=== [1/3] Isolated rehearsal pass 1 ==="
docker exec -i "$test_cid" psql -X -v ON_ERROR_STOP=1 -v "manifest_b64=$manifest_b64" -U sigap_test -d sigap_test \
  < "$root/rewrite/migration/reconcile-and-activate.sql"

read -r r1_enabled r1_groups r1_dorms r1_audit < <(
  docker exec "$test_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -At -F ' ' -c "
    SELECT
      (SELECT count(*) FROM identity_users WHERE enabled),
      (SELECT count(*) FROM access_user_groups),
      (SELECT count(*) FROM access_user_dormitories),
      (SELECT count(*) FROM access_admin_audit_events);
  "
)

echo "=== [2/3] Isolated rehearsal pass 2 (idempotency replay) ==="
docker exec -i "$test_cid" psql -X -v ON_ERROR_STOP=1 -v "manifest_b64=$manifest_b64" -U sigap_test -d sigap_test \
  < "$root/rewrite/migration/reconcile-and-activate.sql"

read -r r2_enabled r2_groups r2_dorms r2_audit < <(
  docker exec "$test_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -At -F ' ' -c "
    SELECT
      (SELECT count(*) FROM identity_users WHERE enabled),
      (SELECT count(*) FROM access_user_groups),
      (SELECT count(*) FROM access_user_dormitories),
      (SELECT count(*) FROM access_admin_audit_events);
  "
)

if [ "$r1_enabled:$r1_groups:$r1_dorms:$r1_audit" != "$r2_enabled:$r2_groups:$r2_dorms:$r2_audit" ]; then
  printf 'Idempotency check failed: pass1=%s:%s:%s:%s pass2=%s:%s:%s:%s\n' \
    "$r1_enabled" "$r1_groups" "$r1_dorms" "$r1_audit" \
    "$r2_enabled" "$r2_groups" "$r2_dorms" "$r2_audit" >&2
  exit 1
fi
printf 'Idempotency verified (enabled=%s groups=%s dorms=%s audit=%s).\n' \
  "$r2_enabled" "$r2_groups" "$r2_dorms" "$r2_audit"

echo "=== [3/3] Synthetic fixture manifest contract test (ROLLBACK inside clone) ==="
synth_b64=$(base64 -w0 "$root/rewrite/migration/fixtures/reconciliation-manifest.example.json")
docker exec -i "$test_cid" psql -X -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test <<'EOSQL'
BEGIN;
INSERT INTO academic_dormitories(id, name, group_scope)
VALUES (gen_random_uuid(), 'Asrama Contoh A', 'PUTRA')
ON CONFLICT DO NOTHING;

INSERT INTO identity_users(id, username, display_name, password_hash, role_id, enabled)
VALUES
  (gen_random_uuid(), 'contoh-operator-putra', 'Operator Sintetis', '$2b$10$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUVWXYZ01234', (SELECT id FROM identity_roles WHERE name = 'OPERATOR_DORM'), false),
  (gen_random_uuid(), 'contoh-duplikat-nonaktif', 'Duplikat Sintetis', '$2b$10$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUVWXYZ01234', (SELECT id FROM identity_roles WHERE name = 'PENGAJAR'), true);
COMMIT;
EOSQL
docker exec -i "$test_cid" psql -X -v ON_ERROR_STOP=1 -v "manifest_b64=$synth_b64" -U sigap_test -d sigap_test \
  < "$root/rewrite/migration/reconcile-and-activate.sql"
docker exec "$test_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -c "
  DO \$\$
  BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM identity_users u
      JOIN access_user_groups g ON g.user_id = u.id AND g.group_scope = 'PUTRA'
      JOIN access_user_dormitories ud ON ud.user_id = u.id
      JOIN academic_dormitories d ON d.id = ud.dormitory_id AND d.name = 'Asrama Contoh A'
      WHERE u.username = 'contoh-operator-putra' AND u.enabled
    ) THEN
      RAISE EXCEPTION 'Synthetic enabled manifest assertion failed';
    END IF;
    IF EXISTS (SELECT 1 FROM identity_users WHERE username = 'contoh-duplikat-nonaktif' AND enabled) THEN
      RAISE EXCEPTION 'Synthetic disabled manifest assertion failed';
    END IF;
  END \$\$;
"

if [ "$mode" = "--local" ]; then
  echo "=== Applying verified reconciliation to local preview database ==="
  docker exec -i "$preview" psql -X -v ON_ERROR_STOP=1 -v "manifest_b64=$manifest_b64" -U sigap_rewrite_dev -d sigap_rewrite_dev \
    < "$root/rewrite/migration/reconcile-and-activate.sql"
  printf 'Local reconciliation applied (pre-change backup saved at %s).\n' "$backup_path"
fi

printf 'reconcile-and-activate %s passed.\n' "$mode"
