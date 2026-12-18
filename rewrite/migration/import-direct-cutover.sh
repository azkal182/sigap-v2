#!/usr/bin/env bash
set -euo pipefail
umask 077

# Docker-Free Direct-Database Full Cutover Importer (V0 -> V6c-2 + V3/V4 + ADMIN + Parity + Reconciliation)
#
# Runs directly via native PostgreSQL client (`psql` / `pg_dump`) against any authorized
# target PostgreSQL URL (bare-metal or managed Postgres) from either:
#   - a live frozen/read-only legacy PostgreSQL database (`--source-url`), OR
#   - a plain SQL dump file (`--source-file`) restored temporarily via `--staging-source-url`
#     or a temporary scratch database on the target Postgres server.
#
# Requires: `psql`, `pg_dump`, `python3`, `sha256sum`, `base64`.
# (For dev machines without native `postgresql-client`, `--docker-pg-client` may be passed
# explicitly to execute `psql`/`pg_dump` via `postgres:16` client containers.)

root=$(cd "$(dirname "$0")/../.." && pwd -P)

usage() {
  cat >&2 <<'EOF'
Usage:
  bash rewrite/migration/import-direct-cutover.sh \
    (--source-url <postgres://...> | --source-file <dump.sql>) \
    --target-url <postgres://...> \
    [--confirm-target-db <dbname>] \
    [--staging-source-url <postgres://...>] \
    [--preset final-putra-cutover | --manifest <path> | --no-reconcile] \
    [--reset-db] [--skip-migrations] [--with-local-preview] [--docker-pg-client]

Environment fallbacks (recommended so credentials stay out of shell history):
  SIGAP_SOURCE_DATABASE_URL, SIGAP_TARGET_DATABASE_URL, SIGAP_STAGING_SOURCE_URL
EOF
  exit 2
}

source_url="${SIGAP_SOURCE_DATABASE_URL:-}"
source_file=''
target_url="${SIGAP_TARGET_DATABASE_URL:-}"
staging_source_url="${SIGAP_STAGING_SOURCE_URL:-}"
confirm_target_db=''
reconcile_mode='preset:final-putra-cutover'
manifest_arg=''
reset_db=0
skip_migrations=0
with_local_preview=0
docker_pg_client=0

while [ "$#" -gt 0 ]; do
  case "$1" in
    --source-url)
      [ "$#" -ge 2 ] || usage
      source_url=$2
      shift 2
      ;;
    --source-file)
      [ "$#" -ge 2 ] || usage
      source_file=$2
      shift 2
      ;;
    --target-url)
      [ "$#" -ge 2 ] || usage
      target_url=$2
      shift 2
      ;;
    --staging-source-url)
      [ "$#" -ge 2 ] || usage
      staging_source_url=$2
      shift 2
      ;;
    --confirm-target-db)
      [ "$#" -ge 2 ] || usage
      confirm_target_db=$2
      shift 2
      ;;
    --no-reconcile)
      reconcile_mode='none'
      manifest_arg=''
      shift
      ;;
    --preset)
      [ "$#" -ge 2 ] || usage
      case "$2" in
        final-putra-cutover)
          reconcile_mode='preset:final-putra-cutover'
          manifest_arg=''
          ;;
        *)
          printf 'Unsupported preset: %s\n' "$2" >&2
          exit 2
          ;;
      esac
      shift 2
      ;;
    --manifest)
      [ "$#" -ge 2 ] || usage
      reconcile_mode='manifest'
      manifest_arg=$(realpath -e -- "$2")
      [ -f "$manifest_arg" ] || { printf 'Manifest not found: %s\n' "$2" >&2; exit 2; }
      shift 2
      ;;
    --reset-db)
      reset_db=1
      shift
      ;;
    --skip-migrations)
      skip_migrations=1
      shift
      ;;
    --with-local-preview)
      with_local_preview=1
      shift
      ;;
    --docker-pg-client)
      docker_pg_client=1
      shift
      ;;
    -h|--help)
      usage
      ;;
    *)
      printf 'Unknown argument: %s\n' "$1" >&2
      usage
      ;;
  esac
done

[ -n "$target_url" ] || { printf 'ERROR: --target-url (or SIGAP_TARGET_DATABASE_URL) is required.\n' >&2; usage; }
if [ -n "$source_url" ] && [ -n "$source_file" ]; then
  printf 'ERROR: Specify either --source-url OR --source-file, not both.\n' >&2
  exit 2
fi
if [ -z "$source_url" ] && [ -z "$source_file" ]; then
  printf 'ERROR: Either --source-url or --source-file is required.\n' >&2
  usage
fi

if [ -n "$source_file" ]; then
  source_file=$(realpath -e -- "$source_file")
  [ -f "$source_file" ] || { printf 'ERROR: Source file not found: %s\n' "$source_file" >&2; exit 2; }
fi

if [ "$docker_pg_client" = 0 ]; then
  for cmd in psql pg_dump; do
    if ! command -v "$cmd" >/dev/null 2>&1; then
      printf 'ERROR: %s not found on PATH. Install postgresql-client (or pass --docker-pg-client on dev hosts).\n' "$cmd" >&2
      exit 1
    fi
  done
else
  command -v docker >/dev/null 2>&1 || { printf 'ERROR: docker not found for --docker-pg-client.\n' >&2; exit 1; }
fi

parse_pg_url() {
  python3 - "$1" <<'PY'
import sys, urllib.parse
u = urllib.parse.urlparse(sys.argv[1])
if u.scheme not in ('postgres', 'postgresql') or not u.hostname or not u.path or u.path == '/':
    raise SystemExit('INVALID_URL')
db = u.path.lstrip('/').split('/')[0]
port = u.port or 5432
print(f'{u.hostname}\t{port}\t{db}')
PY
}

replace_pg_url_db() {
  python3 - "$1" "$2" <<'PY'
import sys, urllib.parse
u = urllib.parse.urlparse(sys.argv[1])
new_db = sys.argv[2]
print(urllib.parse.urlunparse((u.scheme, u.netloc, '/' + new_db, u.params, u.query, u.fragment)))
PY
}

read -r target_host target_port target_db < <(parse_pg_url "$target_url") || {
  printf 'ERROR: Invalid --target-url.\n' >&2
  exit 2
}

if [ "$target_db" != "sigap_test" ] && [ "$target_db" != "sigap_rewrite_dev" ]; then
  if [ "$confirm_target_db" != "$target_db" ]; then
    printf 'ERROR: Target database is %s (on %s:%s). Pass --confirm-target-db %s explicitly to confirm.\n' \
      "$target_db" "$target_host" "$target_port" "$target_db" >&2
    exit 2
  fi
fi

# Run psql / pg_dump natively or via --docker-pg-client without echoing secrets in args/logs
run_psql_url() {
  local url="$1"; shift
  if [ "$docker_pg_client" = 0 ]; then
    psql "$url" "$@"
  else
    docker exec -i \
      -e "SIGAP_PG_URL=$url" \
      -e "PGOPTIONS=${PGOPTIONS:-}" \
      "$client_cid" \
      bash -c 'exec psql "$SIGAP_PG_URL" "$@"' _ "$@"
  fi
}

run_pg_dump_url() {
  local url="$1"; shift
  if [ "$docker_pg_client" = 0 ]; then
    pg_dump "$url" "$@"
  else
    docker exec -i \
      -e "SIGAP_PG_URL=$url" \
      "$client_cid" \
      bash -c 'exec pg_dump "$SIGAP_PG_URL" "$@"' _ "$@"
  fi
}

export PGOPTIONS="-c sigap.authorized_target_db=$target_db"

work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-direct-cutover.XXXXXX")
client_cid=''
temp_db_created=''
temp_admin_url=''

cleanup() {
  # Drop leftover staging schemas if target was interrupted mid-import
  run_psql_url "$target_url" -X -q -c 'DROP SCHEMA IF EXISTS legacy_import, legacy_v0b, legacy_v0c, legacy_v0d, legacy_v1 CASCADE;' >/dev/null 2>&1 || true
  if [ -n "$temp_db_created" ] && [ -n "$temp_admin_url" ]; then
    run_psql_url "$temp_admin_url" -X -q -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$temp_db_created' AND pid <> pg_backend_pid();" >/dev/null 2>&1 || true
    run_psql_url "$temp_admin_url" -X -q -c "DROP DATABASE IF EXISTS \"$temp_db_created\";" >/dev/null 2>&1 || true
  fi
  [ -n "$client_cid" ] && docker rm -f "$client_cid" >/dev/null 2>&1 || true
  rm -rf -- "$work"
}
trap cleanup EXIT

if [ "$docker_pg_client" = 1 ]; then
  client_cid=$(docker run -d --rm --network host --entrypoint sleep postgres:16 3600)
fi

printf '=== [1/7] Verifying target connectivity (%s:%s/%s) ===\n' "$target_host" "$target_port" "$target_db"
run_psql_url "$target_url" -X -q -At -v ON_ERROR_STOP=1 -c "SELECT current_database();" >/dev/null

# Prepare source DB connection (direct URL or temporary restore of .sql dump)
if [ -n "$source_file" ]; then
  source_sha=$(sha256sum "$source_file" | cut -d' ' -f1)
  if [ -n "$staging_source_url" ]; then
    source_url="$staging_source_url"
    read -r src_host src_port src_db < <(parse_pg_url "$source_url")
    printf '=== [2/7] Restoring dump into staging database (%s:%s/%s) ===\n' "$src_host" "$src_port" "$src_db"
    run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c "DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;" >/dev/null
  else
    temp_db_created="sigap_legacy_tmp_$(head -c 6 /dev/urandom | od -An -tx1 | tr -d ' \n')"
    temp_admin_url=$(replace_pg_url_db "$target_url" "postgres")
    printf '=== [2/7] Creating temporary staging DB %s on %s:%s and restoring dump ===\n' "$temp_db_created" "$target_host" "$target_port"
    run_psql_url "$temp_admin_url" -X -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$temp_db_created\";" >/dev/null
    source_url=$(replace_pg_url_db "$target_url" "$temp_db_created")
    read -r src_host src_port src_db < <(parse_pg_url "$source_url")
  fi
  run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 < "$source_file" >"$work/src-restore.out" 2>"$work/src-restore.err" || {
    printf 'ERROR: Failed strict restore of %s (see %s if needed, inspect without sharing PII).\n' "$source_file" "$work/src-restore.err" >&2
    exit 1
  }
else
  read -r src_host src_port src_db < <(parse_pg_url "$source_url") || {
    printf 'ERROR: Invalid --source-url.\n' >&2
    exit 2
  }
  source_sha=$(printf 'direct-url:%s:%s/%s:%s' "$src_host" "$src_port" "$src_db" "$(date -u +%Y%m%dT%H%M%SZ)" | sha256sum | cut -d' ' -f1)
  printf '=== [2/7] Verifying direct legacy source (%s:%s/%s) ===\n' "$src_host" "$src_port" "$src_db"
  run_psql_url "$source_url" -X -q -At -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM public.\"User\";" >/dev/null
fi

unsupported=$(run_psql_url "$source_url" -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -c \
  'SELECT (SELECT count(*) FROM public."Teacher" WHERE "substituteTeacherId" IS NOT NULL),(SELECT count(*) FROM public."Class" WHERE "teacherId" IS NOT NULL),(SELECT count(*) FROM public."TeacherSubjectClass")')
[ "$unsupported" = '0|0|0' ] || {
  printf 'ERROR: Legacy source contains teacher pairs, linked homerooms, or TeacherSubjectClass (%s) requiring explicit mapping.\n' "$unsupported" >&2
  exit 1
}

existing_state=$(run_psql_url "$target_url" -X -q -A -t -v ON_ERROR_STOP=1 -c "
  SELECT
    COALESCE((SELECT (xpath('/row/cnt/text()', query_to_xml('SELECT count(*) AS cnt FROM public.identity_users', false, true, '')))[1]::text::bigint WHERE to_regclass('public.identity_users') IS NOT NULL), 0)
  + COALESCE((SELECT (xpath('/row/cnt/text()', query_to_xml('SELECT count(*) AS cnt FROM public.academic_students', false, true, '')))[1]::text::bigint WHERE to_regclass('public.academic_students') IS NOT NULL), 0)
  + COALESCE((SELECT (xpath('/row/cnt/text()', query_to_xml('SELECT count(*) AS cnt FROM public.academic_dormitories', false, true, '')))[1]::text::bigint WHERE to_regclass('public.academic_dormitories') IS NOT NULL), 0)")

if [ "${existing_state:-0}" != 0 ]; then
  if [ "$reset_db" != 1 ]; then
    printf 'ERROR: Target %s is not empty (state=%s). Pass --reset-db explicitly to backup and reset it before full cutover.\n' "$target_db" "$existing_state" >&2
    exit 1
  fi
  backup_dir="$root/rewrite/.local-backups"
  mkdir -p -m 700 "$backup_dir"
  chmod 700 "$backup_dir"
  backup_path=$(mktemp "$backup_dir/direct-cutover-before.XXXXXXXX.dump")
  printf '=== [3/7] Backing up existing %s before reset ===\n' "$target_db"
  run_pg_dump_url "$target_url" -Fc --no-owner --no-privileges > "$backup_path" || {
    rm -f "$backup_path"
    printf 'ERROR: Pre-reset backup failed; target database untouched.\n' >&2
    exit 1
  }
  chmod 600 "$backup_path"
  printf 'Pre-reset backup saved at %s\n' "$backup_path"
  if [ "$with_local_preview" = 1 ] && [ -f "$root/rewrite/.local-preview-credentials" ]; then
    cred_backup=$(mktemp "$backup_dir/local-preview-credentials.before.XXXXXXXX")
    mv "$root/rewrite/.local-preview-credentials" "$cred_backup"
    chmod 600 "$cred_backup"
  fi
  run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid();" >/dev/null || true
  run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -c "DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;" >/dev/null
else
  printf '=== [3/7] Target %s is empty ===\n' "$target_db"
fi

if [ "$skip_migrations" = 0 ]; then
  printf '=== [4/7] Applying rewrite schema migrations ===\n'
  backend_bin=''
  if [ -x "${SIGAP_BACKEND_BIN:-}" ]; then
    backend_bin="$SIGAP_BACKEND_BIN"
  elif [ -x "$root/rewrite/backend/target/release/sigap-backend" ]; then
    backend_bin="$root/rewrite/backend/target/release/sigap-backend"
  elif [ -x "$root/rewrite/backend/target/debug/sigap-backend" ]; then
    backend_bin="$root/rewrite/backend/target/debug/sigap-backend"
  fi

  if [ -n "$backend_bin" ]; then
    (
      [ -n "${SIGAP_MEMBER_API_BASE_URL:-}" ] || unset SIGAP_MEMBER_API_BASE_URL
      [ -n "${SIGAP_MEMBER_API_KEY:-}" ] || unset SIGAP_MEMBER_API_KEY
      [ -n "${SIGAP_METRICS_TOKEN:-}" ] || unset SIGAP_METRICS_TOKEN
      SIGAP_ENV=local SIGAP_BIND_ADDRESS=127.0.0.1:3001 SIGAP_WEB_ORIGIN=http://127.0.0.1:5173 \
        SIGAP_DATABASE_URL="$target_url" "$backend_bin" migrate
    ) >/dev/null
  elif command -v cargo >/dev/null 2>&1; then
    (
      cd "$root/rewrite/backend"
      [ -n "${SIGAP_MEMBER_API_BASE_URL:-}" ] || unset SIGAP_MEMBER_API_BASE_URL
      [ -n "${SIGAP_MEMBER_API_KEY:-}" ] || unset SIGAP_MEMBER_API_KEY
      [ -n "${SIGAP_METRICS_TOKEN:-}" ] || unset SIGAP_METRICS_TOKEN
      SIGAP_ENV=local SIGAP_BIND_ADDRESS=127.0.0.1:3001 SIGAP_WEB_ORIGIN=http://127.0.0.1:5173 \
        SIGAP_DATABASE_URL="$target_url" cargo run --offline --locked -- migrate
    ) >/dev/null
  else
    printf 'Applying SQL migration files directly via psql (no sigap-backend binary or cargo on host; run sigap-backend migrate later only if _sqlx_migrations is populated)...\n'
    for mig in "$root"/rewrite/backend/migrations/*.sql; do
      run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 < "$mig" >/dev/null
    done
  fi
else
  printf '=== [4/7] Skipped migrations (--skip-migrations) ===\n'
fi

echo "=== [5/7] Importing V0 -> V0b -> V0c -> V0d -> V1 -> V3/V4 -> PENGAJAR/ADMIN -> V5 -> V6c-1 -> V6c-2 ==="

# V0
run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
BEGIN;
CREATE SCHEMA legacy_import;
CREATE TABLE legacy_import."Role" (id text PRIMARY KEY, name text NOT NULL, "canEdit" boolean);
CREATE TABLE legacy_import."User" (id text PRIMARY KEY, "roleId" text NOT NULL, username text NOT NULL, name text NOT NULL, password text NOT NULL, "mustChangeCredentials" boolean NOT NULL);
CREATE TABLE legacy_import."Permission" (id text PRIMARY KEY, resource text NOT NULL, action text NOT NULL, name text NOT NULL, label text);
CREATE TABLE legacy_import."Dormitory" (id text PRIMARY KEY, name text NOT NULL, gender text);
CREATE TABLE legacy_import."RolePermission" ("roleId" text NOT NULL, permission_id text NOT NULL);
CREATE TABLE legacy_import."UserPermission" ("userId" text NOT NULL, permission_id text NOT NULL, allow boolean NOT NULL);
CREATE TABLE legacy_import."UserDormitory" ("userId" text NOT NULL, dormitory_id text NOT NULL);
CREATE TABLE legacy_import.role_dormitory ("roleId" text NOT NULL, dormitory_id text NOT NULL);
CREATE TABLE legacy_import."Track" (id text PRIMARY KEY, name text NOT NULL);
CREATE TABLE legacy_import."Class" (id text PRIMARY KEY, name text NOT NULL, "dormitoryId" text NOT NULL, "trackId" text NOT NULL);
CREATE TABLE legacy_import."Student" (id text PRIMARY KEY, nis text NOT NULL, id_anggota text, name text NOT NULL, gender text, status text, "dormitoryId" text);
CREATE TABLE legacy_import."History" (id text PRIMARY KEY, "studentId" text NOT NULL, "classId" text NOT NULL, status text NOT NULL, "startDate" timestamp NOT NULL);
CREATE TABLE legacy_import."DormitoryHistory" ("studentId" text NOT NULL);
COMMIT;
SQL

for kind in Role User Permission Dormitory RolePermission UserPermission UserDormitory role_dormitory Track Class Student History DormitoryHistory; do
  case "$kind" in
    Role) columns='id,name,"canEdit"'; source_table='public."Role"'; source_columns="$columns" ;;
    User) columns='id,"roleId",username,name,password,"mustChangeCredentials"'; source_table='public."User"'; source_columns="$columns" ;;
    Permission) columns='id,resource,action,name,label'; source_table='public."Permission"'; source_columns="$columns" ;;
    Dormitory) columns='id,name,gender'; source_table='public."Dormitory"'; source_columns='id,name,gender::text' ;;
    RolePermission) columns='"roleId",permission_id'; source_table='public."RolePermission"'; source_columns="$columns" ;;
    UserPermission) columns='"userId",permission_id,allow'; source_table='public."UserPermission"'; source_columns="$columns" ;;
    UserDormitory) columns='"userId",dormitory_id'; source_table='public."UserDormitory"'; source_columns="$columns" ;;
    role_dormitory) columns='"roleId",dormitory_id'; source_table='public.role_dormitory'; source_columns="$columns" ;;
    Track) columns='id,name'; source_table='public."Track"'; source_columns="$columns" ;;
    Class) columns='id,name,"dormitoryId","trackId"'; source_table='public."Class"'; source_columns="$columns" ;;
    Student) columns='id,nis,id_anggota,name,gender,status,"dormitoryId"'; source_table='public."Student"'; source_columns='id,nis,id_anggota,name,gender::text,status::text,"dormitoryId"' ;;
    DormitoryHistory) columns='"studentId"'; source_table='public."DormitoryHistory"'; source_columns="$columns" ;;
    History) columns='id,"studentId","classId",status,"startDate"'; source_table='public."History"'; source_columns='id,"studentId","classId",status::text,"startDate"' ;;
  esac
  run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c "COPY (SELECT $source_columns FROM $source_table) TO STDOUT" | \
    run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -c "COPY legacy_import.\"$kind\" ($columns) FROM STDIN" >/dev/null
done
run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -v source_sha256="$source_sha" < "$root/rewrite/migration/import-v0-local.sql" >/dev/null
if [ "$with_local_preview" = 1 ]; then
  [ "$target_db" = "sigap_rewrite_dev" ] || { printf 'ERROR: --with-local-preview is only valid for sigap_rewrite_dev.\n' >&2; exit 2; }
  python3 "$root/rewrite/migration/bootstrap-v0-local.py"
fi

# V0b
run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
BEGIN;
CREATE SCHEMA legacy_v0b;
CREATE TABLE legacy_v0b."ExcludedStudent"(id text PRIMARY KEY,nis text NOT NULL,id_anggota text,name text NOT NULL,gender text,status text);
CREATE TABLE legacy_v0b."Student"(id text PRIMARY KEY,"exitDate" timestamp,"exitReason" text,"exitNotes" text);
CREATE TABLE legacy_v0b."History"(id text PRIMARY KEY,"studentId" text NOT NULL,"classId" text NOT NULL,"startDate" timestamp NOT NULL,"endDate" timestamp,status text NOT NULL,score integer,"classNameAtThatTime" text,"classTeacherAtThatTime" text,"dormNameAtThatTime" text,"trackNameAtThatTime" text,"createdAt" timestamp NOT NULL,"updatedAt" timestamp NOT NULL);
CREATE TABLE legacy_v0b."DormitoryHistory"(id text PRIMARY KEY,"studentId" text NOT NULL,"dormitoryId" text NOT NULL,"startDate" timestamp NOT NULL,"endDate" timestamp,status text NOT NULL,"dormNameAtThatTime" text NOT NULL,"createdAt" timestamp NOT NULL,"updatedAt" timestamp NOT NULL);
COMMIT;
SQL
for kind in Student History DormitoryHistory; do
  if [ "$kind" = Student ]; then
    columns='id,"exitDate","exitReason","exitNotes"'
    source_columns='s.id,s."exitDate",s."exitReason",s."exitNotes"'
    source_from='public."Student" s'
  elif [ "$kind" = History ]; then
    columns='id,"studentId","classId","startDate","endDate",status,score,"classNameAtThatTime","classTeacherAtThatTime","dormNameAtThatTime","trackNameAtThatTime","createdAt","updatedAt"'
    source_columns='h.id,h."studentId",h."classId",h."startDate",h."endDate",h.status::text,h.score,h."classNameAtThatTime",h."classTeacherAtThatTime",h."dormNameAtThatTime",h."trackNameAtThatTime",h."createdAt",h."updatedAt"'
    source_from='public."History" h JOIN public."Student" s ON s.id=h."studentId"'
  else
    columns='id,"studentId","dormitoryId","startDate","endDate",status,"dormNameAtThatTime","createdAt","updatedAt"'
    source_columns='h.id,h."studentId",h."dormitoryId",h."startDate",h."endDate",h.status::text,h."dormNameAtThatTime",h."createdAt",h."updatedAt"'
    source_from='public."DormitoryHistory" h JOIN public."Student" s ON s.id=h."studentId"'
  fi
  run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c "COPY (SELECT $source_columns FROM $source_from WHERE s.\"dormitoryId\" IS NOT NULL OR EXISTS (SELECT 1 FROM public.\"DormitoryHistory\" dh WHERE dh.\"studentId\"=s.id)) TO STDOUT" | \
    run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -c "COPY legacy_v0b.\"$kind\" ($columns) FROM STDIN" >/dev/null
done
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c 'COPY (SELECT s.id,s.nis,s.id_anggota,s.name,s.gender::text,s.status::text FROM public."Student" s WHERE s."dormitoryId" IS NULL AND NOT EXISTS(SELECT 1 FROM public."DormitoryHistory" dh WHERE dh."studentId"=s.id)) TO STDOUT' | \
  run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -c 'COPY legacy_v0b."ExcludedStudent" (id,nis,id_anggota,name,gender,status) FROM STDIN' >/dev/null
run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -v source_sha256="$source_sha" < "$root/rewrite/migration/v0b-history-import.sql" >/dev/null
run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -c 'DROP SCHEMA legacy_v0b CASCADE' >/dev/null

# V0c
run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
BEGIN;
CREATE SCHEMA legacy_v0c;
CREATE TABLE legacy_v0c."Dormitory"(id text PRIMARY KEY,level integer NOT NULL);
CREATE TABLE legacy_v0c."Track"(id text PRIMARY KEY,"targetDays" integer NOT NULL,level integer);
CREATE TABLE legacy_v0c."Class"(id text PRIMARY KEY,active boolean,teacher text NOT NULL,"trackId" text NOT NULL,"dormitoryId" text NOT NULL);
CREATE TABLE legacy_v0c."Subject"(id text PRIMARY KEY,name text NOT NULL,"trackId" text NOT NULL,"createdAt" timestamp NOT NULL,"updatedAt" timestamp NOT NULL);
CREATE TABLE legacy_v0c."Sks"(id text PRIMARY KEY,name text NOT NULL,"trackId" text,"passingGrade" integer,"sksKey" text,"validFrom" timestamp NOT NULL,"validTo" timestamp,"deletedAt" timestamp);
CREATE TABLE legacy_v0c."DormitoryTrack"("dormitoryId" text NOT NULL,"trackId" text NOT NULL,level integer NOT NULL,PRIMARY KEY("dormitoryId","trackId"));
COMMIT;
SQL
for kind in Dormitory Track Class Subject Sks DormitoryTrack; do
  case "$kind" in
    Dormitory) columns='id,level';;
    Track) columns='id,"targetDays",level';;
    Class) columns='id,active,teacher,"trackId","dormitoryId"';;
    Subject) columns='id,name,"trackId","createdAt","updatedAt"';;
    Sks) columns='id,name,"trackId","passingGrade","sksKey","validFrom","validTo","deletedAt"';;
    DormitoryTrack) columns='"dormitoryId","trackId",level';;
  esac
  run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c "COPY (SELECT $columns FROM public.\"$kind\") TO STDOUT" | \
    run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -c "COPY legacy_v0c.\"$kind\" ($columns) FROM STDIN" >/dev/null
done
run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -v source_sha256="$source_sha" < "$root/rewrite/migration/v0c-structure-import.sql" >/dev/null
run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -c 'DROP SCHEMA legacy_v0c CASCADE' >/dev/null

# V0d
run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
BEGIN;
CREATE SCHEMA legacy_v0d;
CREATE TABLE legacy_v0d.teachers(id text PRIMARY KEY,user_id text NOT NULL,name text NOT NULL,active boolean NOT NULL,deleted_at timestamp,salary_grade text);
CREATE TABLE legacy_v0d.teacher_dormitories(teacher_id text NOT NULL,dormitory_id text NOT NULL,PRIMARY KEY(teacher_id,dormitory_id));
CREATE TABLE legacy_v0d.slots(id text PRIMARY KEY,dormitory_id text NOT NULL,slot_number integer NOT NULL,start_time text NOT NULL,end_time text NOT NULL);
CREATE TABLE legacy_v0d.schedules(id text PRIMARY KEY,class_id text NOT NULL,subject_id text NOT NULL,teacher_id text NOT NULL,slot_id text NOT NULL,day_of_week smallint NOT NULL,active boolean NOT NULL,valid_from timestamp NOT NULL,valid_to timestamp);
COMMIT;
SQL
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c 'COPY (SELECT id,"userId",name,active,"deletedAt","salaryGrade"::text FROM public."Teacher") TO STDOUT' | \
  run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -c 'COPY legacy_v0d.teachers(id,user_id,name,active,deleted_at,salary_grade) FROM STDIN' >/dev/null
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c 'COPY (SELECT "teacherId","dormitoryId" FROM public."TeacherDormitory") TO STDOUT' | \
  run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -c 'COPY legacy_v0d.teacher_dormitories(teacher_id,dormitory_id) FROM STDIN' >/dev/null
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c 'COPY (SELECT id,"dormitoryId",slot,"startTime","endTime" FROM public."ScheduleSlot") TO STDOUT' | \
  run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -c 'COPY legacy_v0d.slots(id,dormitory_id,slot_number,start_time,end_time) FROM STDIN' >/dev/null
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c 'COPY (SELECT id,"classId","subjectId","teacherId","scheduleSlotId","dayOfWeek",active,"validFrom","validTo" FROM public."Schedule") TO STDOUT' | \
  run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -c 'COPY legacy_v0d.schedules(id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,valid_to) FROM STDIN' >/dev/null
sed '/^BEGIN;$/d; /^COMMIT;$/d' "$root/rewrite/migration/v0d-teachers-import.sql" > "$work/v0d-combined.sql"
sed '/^BEGIN;$/d; /^COMMIT;$/d' "$root/rewrite/migration/v0d-schedules-import.sql" >> "$work/v0d-combined.sql"
run_psql_url "$target_url" -X -q -1 -v ON_ERROR_STOP=1 < "$work/v0d-combined.sql" >/dev/null
run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -c 'DROP SCHEMA legacy_v0d CASCADE' >/dev/null

# V1
run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
BEGIN;
CREATE SCHEMA legacy_v1;
CREATE TABLE legacy_v1."Absence"(id text PRIMARY KEY,"studentId" text NOT NULL,"scheduleId" text NOT NULL,"filledByTeacherId" text,date timestamp NOT NULL,"absentDate" text NOT NULL,status text NOT NULL,"autoFromPermit" boolean NOT NULL,note text,"createdAt" timestamp NOT NULL,"updatedAt" timestamp NOT NULL);
CREATE TABLE legacy_v1."Permit"(id text PRIMARY KEY,"studentId" text NOT NULL,"createdByUserId" text NOT NULL,"startDate" timestamp NOT NULL,"endDate" timestamp,"allowedSlots" integer[] NOT NULL,"permitSTatus" text NOT NULL,reason text NOT NULL,"createdAt" timestamp NOT NULL,"updatedAt" timestamp NOT NULL);
CREATE TABLE legacy_v1."TeacherAbsence"(id text PRIMARY KEY,"teacherId" text NOT NULL,"scheduleId" text NOT NULL,date timestamp NOT NULL,"dateKey" text NOT NULL,status text NOT NULL,note text,"createdAt" timestamp NOT NULL,"updatedAt" timestamp NOT NULL);
COMMIT;
SQL
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c 'COPY (SELECT a.id,a."studentId",a."scheduleId",a."filledByTeacherId",a.date,a."absentDate",a.status::text,a."autoFromPermit",a.note,a."createdAt",a."updatedAt" FROM public."Absence" a JOIN public."Student" s ON s.id=a."studentId" WHERE s."dormitoryId" IS NOT NULL OR EXISTS (SELECT 1 FROM public."DormitoryHistory" dh WHERE dh."studentId"=s.id)) TO STDOUT' | \
  run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -c 'COPY legacy_v1."Absence"(id,"studentId","scheduleId","filledByTeacherId",date,"absentDate",status,"autoFromPermit",note,"createdAt","updatedAt") FROM STDIN' >/dev/null
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c 'COPY (SELECT id,"teacherId","scheduleId",date,"dateKey",status::text,note,"createdAt","updatedAt" FROM public."TeacherAbsence") TO STDOUT' | \
  run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -c 'COPY legacy_v1."TeacherAbsence"(id,"teacherId","scheduleId",date,"dateKey",status,note,"createdAt","updatedAt") FROM STDIN' >/dev/null
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c 'COPY (SELECT p.id,p."studentId",p."createdByUserId",p."startDate",p."endDate",p."allowedSlots",p."permitSTatus"::text,p.reason,p."createdAt",p."updatedAt" FROM public."Permit" p JOIN public."Student" s ON s.id=p."studentId" WHERE s."dormitoryId" IS NOT NULL OR EXISTS(SELECT 1 FROM public."DormitoryHistory" dh WHERE dh."studentId"=s.id)) TO STDOUT' | \
  run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -c 'COPY legacy_v1."Permit"(id,"studentId","createdByUserId","startDate","endDate","allowedSlots","permitSTatus",reason,"createdAt","updatedAt") FROM STDIN' >/dev/null
sed '/^BEGIN;$/d; /^COMMIT;$/d' "$root/rewrite/migration/v1-permits-import.sql" > "$work/v1-combined.sql"
sed '/^BEGIN;$/d; /^COMMIT;$/d' "$root/rewrite/migration/v1-attendance-history-import.sql" >> "$work/v1-combined.sql"
run_psql_url "$target_url" -X -q -1 -v ON_ERROR_STOP=1 < "$work/v1-combined.sql" >/dev/null
run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -c 'DROP SCHEMA legacy_v1 CASCADE' >/dev/null

# V3/V4 permit unification + ADMIN/KEAMANAN/KESEHATAN/PENGAJAR permissions
run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 < "$root/rewrite/migration/v3-v4-unify-legacy-permits.sql" >/dev/null
run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 < "$root/rewrite/migration/v1-preview-teacher-permissions.sql" >/dev/null

# V5 (direct psql without Docker)
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c "\copy (SELECT id, \"studentId\", \"sksId\", to_char(\"scheduledAt\", 'YYYY-MM-DD HH24:MI:SS.US'), status, to_char(\"createdAt\", 'YYYY-MM-DD HH24:MI:SS.US') FROM public.\"TestRegistration\" ORDER BY id) TO STDOUT WITH CSV" > "$work/test_registrations.csv"
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c "\copy (SELECT id, \"registrationId\", score, passed, \"attemptNumber\", to_char(\"createdAt\", 'YYYY-MM-DD HH24:MI:SS.US') FROM public.\"Test\" ORDER BY id) TO STDOUT WITH CSV" > "$work/tests.csv"
{
  cat <<'SQL'
BEGIN;
CREATE TEMP TABLE stg_legacy_test_reg (legacy_id text NOT NULL, student_legacy_id text NOT NULL, sks_legacy_id text NOT NULL, scheduled_at_text text, status text NOT NULL, created_at_text text NOT NULL) ON COMMIT DROP;
CREATE TEMP TABLE stg_legacy_test (legacy_id text NOT NULL, reg_legacy_id text NOT NULL, score double precision NOT NULL, passed boolean NOT NULL, attempt_number integer NOT NULL, created_at_text text NOT NULL) ON COMMIT DROP;
COPY stg_legacy_test_reg FROM STDIN WITH CSV;
SQL
  cat "$work/test_registrations.csv"
  printf '\\.\nCOPY stg_legacy_test FROM STDIN WITH CSV;\n'
  cat "$work/tests.csv"
  printf '\\.\n'
  cat <<'SQL'
INSERT INTO academic_exam_registrations (id, legacy_id, student_id, dormitory_id, group_scope, sks_version_id, scheduled_at, scheduled_date, status, revision, source, created_by_user_id, created_at, updated_at)
SELECT md5('sigap-v5-reg:' || r.legacy_id)::uuid, r.legacy_id, s.id, d.id, d.group_scope, sv.id,
  CASE WHEN NULLIF(r.scheduled_at_text, '') IS NULL THEN NULL ELSE (r.scheduled_at_text::timestamp AT TIME ZONE 'UTC') END,
  CASE WHEN NULLIF(r.scheduled_at_text, '') IS NULL THEN NULL ELSE ((r.scheduled_at_text::timestamp AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Jakarta')::date END,
  r.status, 0, 'LEGACY', NULL, (r.created_at_text::timestamp AT TIME ZONE 'UTC'), (r.created_at_text::timestamp AT TIME ZONE 'UTC')
FROM stg_legacy_test_reg r
JOIN academic_students s ON s.legacy_id = r.student_legacy_id
JOIN academic_sks_versions sv ON sv.legacy_id = r.sks_legacy_id
JOIN academic_dormitories d ON d.id = COALESCE(s.dormitory_id, (SELECT h.dormitory_id FROM academic_student_dormitory_history h WHERE h.student_id = s.id ORDER BY h.start_at DESC NULLS LAST, h.id DESC LIMIT 1))
ON CONFLICT (legacy_id) DO NOTHING;

INSERT INTO academic_exam_results (id, legacy_id, registration_id, score, passing_grade_snapshot, passed, attempt_number, revision, graded_by_user_id, graded_at, updated_at)
SELECT md5('sigap-v5-test:' || t.legacy_id)::uuid, t.legacy_id, reg.id, t.score, COALESCE(sv.passing_grade, 0), t.passed, t.attempt_number, 0, NULL, (t.created_at_text::timestamp AT TIME ZONE 'UTC'), (t.created_at_text::timestamp AT TIME ZONE 'UTC')
FROM stg_legacy_test t
JOIN academic_exam_registrations reg ON reg.legacy_id = t.reg_legacy_id
JOIN academic_sks_versions sv ON sv.id = reg.sks_version_id
ON CONFLICT (legacy_id) DO NOTHING;
COMMIT;
SQL
} | run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 >/dev/null

# V6c-1 (direct psql without Docker)
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c "\copy (SELECT id, name, COALESCE(description, '') FROM public.\"Leadership\" ORDER BY id) TO STDOUT WITH CSV" > "$work/leadership_groups.csv"
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c "\copy (SELECT id, name, to_char(\"startDate\", 'YYYY-MM-DD'), to_char(\"endDate\", 'YYYY-MM-DD') FROM public.\"TermLeadership\" ORDER BY id) TO STDOUT WITH CSV" > "$work/leadership_terms.csv"
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c "\copy (SELECT id, \"leadershipId\", \"termLeadershipId\", \"studentId\", role::text, COALESCE(notes, ''), to_char(\"createdAt\", 'YYYY-MM-DD HH24:MI:SS.US') FROM public.\"PositionHistoryLeadership\" ORDER BY id) TO STDOUT WITH CSV" > "$work/leadership_assignments.csv"
{
  cat <<'SQL'
BEGIN;
CREATE TEMP TABLE stg_legacy_leadership_group (legacy_id text NOT NULL, name text NOT NULL, description text) ON COMMIT DROP;
CREATE TEMP TABLE stg_legacy_leadership_term (legacy_id text NOT NULL, name text NOT NULL, start_date date NOT NULL, end_date date NOT NULL) ON COMMIT DROP;
CREATE TEMP TABLE stg_legacy_leadership_assignment (legacy_id text NOT NULL, group_legacy_id text NOT NULL, term_legacy_id text NOT NULL, student_legacy_id text NOT NULL, role text NOT NULL, notes text, created_at_text text NOT NULL) ON COMMIT DROP;
COPY stg_legacy_leadership_group FROM STDIN WITH CSV;
SQL
  cat "$work/leadership_groups.csv"
  printf '\\.\nCOPY stg_legacy_leadership_term FROM STDIN WITH CSV;\n'
  cat "$work/leadership_terms.csv"
  printf '\\.\nCOPY stg_legacy_leadership_assignment FROM STDIN WITH CSV;\n'
  cat "$work/leadership_assignments.csv"
  printf '\\.\n'
  cat <<'SQL'
INSERT INTO leadership_groups (id, legacy_id, name, description)
SELECT md5('sigap-v6c1-group:' || g.legacy_id)::uuid, g.legacy_id, btrim(g.name), NULLIF(btrim(g.description), '') FROM stg_legacy_leadership_group g ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO leadership_terms (id, legacy_id, name, start_date, end_date)
SELECT md5('sigap-v6c1-term:' || t.legacy_id)::uuid, t.legacy_id, btrim(t.name), t.start_date, t.end_date FROM stg_legacy_leadership_term t ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO leadership_assignments (id, legacy_id, group_id, term_id, student_id, role, notes, source, assigned_by_user_id, created_at, updated_at)
SELECT md5('sigap-v6c1-assignment:' || a.legacy_id)::uuid, a.legacy_id, g.id, t.id, s.id, a.role, NULLIF(btrim(a.notes), ''), 'LEGACY', NULL, (a.created_at_text::timestamp AT TIME ZONE 'UTC'), (a.created_at_text::timestamp AT TIME ZONE 'UTC')
FROM stg_legacy_leadership_assignment a
JOIN leadership_groups g ON g.legacy_id = a.group_legacy_id
JOIN leadership_terms t ON t.legacy_id = a.term_legacy_id
JOIN academic_students s ON s.legacy_id = a.student_legacy_id
WHERE NOT EXISTS (SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id)
ON CONFLICT (legacy_id) DO NOTHING;
COMMIT;
SQL
} | run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 >/dev/null

# V6c-2 (direct psql without Docker)
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c "\copy (SELECT id, name, COALESCE(to_char(\"startsAt\", 'YYYY-MM-DD HH24:MI:SS.US'), ''), COALESCE(to_char(\"endsAt\", 'YYYY-MM-DD HH24:MI:SS.US'), ''), \"isActive\", template::text, to_char(\"createdAt\", 'YYYY-MM-DD HH24:MI:SS.US'), to_char(\"updatedAt\", 'YYYY-MM-DD HH24:MI:SS.US') FROM public.\"Period\" ORDER BY id) TO STDOUT WITH CSV" > "$work/periods.csv"
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c "\copy (SELECT id, \"periodId\", \"studentId\", answers::text, COALESCE(\"avgScore\"::text, ''), COALESCE(nps::text, ''), to_char(\"createdAt\", 'YYYY-MM-DD HH24:MI:SS.US'), to_char(\"updatedAt\", 'YYYY-MM-DD HH24:MI:SS.US') FROM public.\"Response\" WHERE \"studentId\" IS NOT NULL ORDER BY id) TO STDOUT WITH CSV" > "$work/responses.csv"
{
  cat <<'SQL'
BEGIN;
CREATE TEMP TABLE stg_legacy_survey_period (legacy_id text NOT NULL, name text NOT NULL, starts_at_text text, ends_at_text text, is_active boolean NOT NULL, template_json text NOT NULL, created_at_text text NOT NULL, updated_at_text text NOT NULL) ON COMMIT DROP;
CREATE TEMP TABLE stg_legacy_survey_response (legacy_id text NOT NULL, period_legacy_id text NOT NULL, student_legacy_id text NOT NULL, answers_json text NOT NULL, avg_score_text text, nps_text text, created_at_text text NOT NULL, updated_at_text text NOT NULL) ON COMMIT DROP;
COPY stg_legacy_survey_period FROM STDIN WITH CSV;
SQL
  cat "$work/periods.csv"
  printf '\\.\nCOPY stg_legacy_survey_response FROM STDIN WITH CSV;\n'
  cat "$work/responses.csv"
  printf '\\.\n'
  cat <<'SQL'
WITH existing_active AS (SELECT EXISTS(SELECT 1 FROM survey_periods WHERE is_active = true) AS has_active),
ranked_periods AS (SELECT p.*, row_number() OVER (PARTITION BY p.is_active ORDER BY p.created_at_text DESC) AS rn FROM stg_legacy_survey_period p)
INSERT INTO survey_periods (id, legacy_id, name, starts_at, ends_at, is_active, template, created_by_user_id, created_at, updated_at)
SELECT md5('sigap-v6c2-period:' || p.legacy_id)::uuid, p.legacy_id, btrim(p.name),
  CASE WHEN NULLIF(p.starts_at_text, '') IS NULL THEN NULL ELSE (p.starts_at_text::timestamp AT TIME ZONE 'UTC') END,
  CASE WHEN NULLIF(p.ends_at_text, '') IS NULL THEN NULL ELSE (p.ends_at_text::timestamp AT TIME ZONE 'UTC') END,
  CASE WHEN (SELECT has_active FROM existing_active) THEN false ELSE (p.is_active AND p.rn = 1) END,
  p.template_json::jsonb, NULL, (p.created_at_text::timestamp AT TIME ZONE 'UTC'), (p.updated_at_text::timestamp AT TIME ZONE 'UTC')
FROM ranked_periods p ON CONFLICT (legacy_id) DO NOTHING;

INSERT INTO survey_responses (id, legacy_id, period_id, student_id, answers, avg_score, nps, source, created_at, updated_at)
SELECT md5('sigap-v6c2-response:' || r.legacy_id)::uuid, r.legacy_id, p.id, s.id, r.answers_json::jsonb,
  NULLIF(r.avg_score_text, '')::double precision, NULLIF(r.nps_text, '')::integer, 'LEGACY',
  (r.created_at_text::timestamp AT TIME ZONE 'UTC'), (r.updated_at_text::timestamp AT TIME ZONE 'UTC')
FROM stg_legacy_survey_response r
JOIN survey_periods p ON p.legacy_id = r.period_legacy_id
JOIN academic_students s ON s.legacy_id = r.student_legacy_id
WHERE NOT EXISTS (SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id)
ON CONFLICT (legacy_id) DO NOTHING;
COMMIT;
SQL
} | run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 >/dev/null

echo "=== [6/7] Verifying 19-metric raw parity + row-by-row checks + DB invariants ==="
read -r src_users src_students excl_students src_dorms src_classes src_teachers src_schedules src_att_stu src_att_tch src_sec src_health src_exam_reg src_exam_res src_exam_passed src_ldr_grp src_ldr_term src_ldr_asgn excl_ldr_asgn src_srv_per src_srv_res src_srv_avg_cnt < <(
  run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -At -F ' ' -c '
    WITH excluded_students AS (
      SELECT s.id FROM public."Student" s
      WHERE s."dormitoryId" IS NULL AND NOT EXISTS (SELECT 1 FROM public."DormitoryHistory" dh WHERE dh."studentId" = s.id)
    )
    SELECT
      (SELECT count(*) FROM public."User"),
      (SELECT count(*) FROM public."Student"),
      (SELECT count(*) FROM excluded_students),
      (SELECT count(*) FROM public."Dormitory"),
      (SELECT count(*) FROM public."Class"),
      (SELECT count(*) FROM public."Teacher"),
      (SELECT count(*) FROM public."Schedule"),
      (SELECT count(*) FROM public."Absence"),
      (SELECT count(*) FROM public."TeacherAbsence"),
      (SELECT count(*) FROM public."Permit" p JOIN public."User" u ON u.id = p."createdByUserId" JOIN public."Role" r ON r.id = u."roleId" WHERE r.name = '\''KEAMANAN'\''),
      (SELECT count(*) FROM public."Permit" p JOIN public."User" u ON u.id = p."createdByUserId" JOIN public."Role" r ON r.id = u."roleId" WHERE r.name = '\''KESEHATAN'\''),
      (SELECT count(*) FROM public."TestRegistration"),
      (SELECT count(*) FROM public."Test"),
      (SELECT count(*) FROM public."Test" WHERE passed = true),
      (SELECT count(*) FROM public."Leadership"),
      (SELECT count(*) FROM public."TermLeadership"),
      (SELECT count(*) FROM public."PositionHistoryLeadership"),
      (SELECT count(*) FROM public."PositionHistoryLeadership" ph WHERE ph."studentId" IN (SELECT id FROM excluded_students)),
      (SELECT count(*) FROM public."Period"),
      (SELECT count(*) FROM public."Response"),
      (SELECT count(*) FROM public."Response" WHERE "avgScore" IS NOT NULL);'
)

read -r tgt_users tgt_students tgt_dorms tgt_classes tgt_teachers tgt_schedules tgt_att_stu tgt_att_tch tgt_sec tgt_health tgt_exam_reg tgt_exam_res tgt_exam_passed tgt_ldr_grp tgt_ldr_term tgt_ldr_asgn tgt_srv_per tgt_srv_res tgt_srv_avg_cnt < <(
  run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 -At -F ' ' -c "
    SELECT
      (SELECT count(*) FROM identity_users WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM academic_students WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM academic_dormitories WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM academic_classes WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM academic_teachers WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM academic_schedule_versions WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM academic_legacy_attendance_records),
      (SELECT count(*) FROM academic_legacy_teacher_attendance_records),
      (SELECT count(*) FROM security_gate_passes WHERE source = 'LEGACY'),
      (SELECT count(*) FROM health_visits WHERE source = 'LEGACY'),
      (SELECT count(*) FROM academic_exam_registrations WHERE source = 'LEGACY'),
      (SELECT count(*) FROM academic_exam_results WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM academic_exam_results WHERE legacy_id IS NOT NULL AND passed = true),
      (SELECT count(*) FROM leadership_groups WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM leadership_terms WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM leadership_assignments WHERE source = 'LEGACY'),
      (SELECT count(*) FROM survey_periods WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM survey_responses WHERE source = 'LEGACY'),
      (SELECT count(*) FROM survey_responses WHERE source = 'LEGACY' AND avg_score IS NOT NULL);"
)

expected_students=$((src_students - excl_students))
expected_ldr_asgn=$((src_ldr_asgn - excl_ldr_asgn))

check_eq() {
  [ "$2" = "$3" ] || { printf 'ERROR: Parity mismatch on %s (expected=%s actual=%s)\n' "$1" "$2" "$3" >&2; exit 1; }
}
check_eq users "$src_users" "$tgt_users"
check_eq students "$expected_students" "$tgt_students"
check_eq dorms "$src_dorms" "$tgt_dorms"
check_eq classes "$src_classes" "$tgt_classes"
check_eq teachers "$src_teachers" "$tgt_teachers"
check_eq schedules "$src_schedules" "$tgt_schedules"
check_eq student_attendance "$src_att_stu" "$tgt_att_stu"
check_eq teacher_attendance "$src_att_tch" "$tgt_att_tch"
check_eq security_passes "$src_sec" "$tgt_sec"
check_eq health_visits "$src_health" "$tgt_health"
check_eq exam_registrations "$src_exam_reg" "$tgt_exam_reg"
check_eq exam_results "$src_exam_res" "$tgt_exam_res"
check_eq exam_passed "$src_exam_passed" "$tgt_exam_passed"
check_eq leadership_groups "$src_ldr_grp" "$tgt_ldr_grp"
check_eq leadership_terms "$src_ldr_term" "$tgt_ldr_term"
check_eq leadership_assignments "$expected_ldr_asgn" "$tgt_ldr_asgn"
check_eq survey_periods "$src_srv_per" "$tgt_srv_per"
check_eq survey_responses "$src_srv_res" "$tgt_srv_res"
check_eq survey_avg_score "$src_srv_avg_cnt" "$tgt_srv_avg_cnt"

# Row-by-row value parity check (non-PII keys/values only)
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c "\copy (SELECT id, nis, gender::text, status::text FROM public.\"Student\" WHERE \"dormitoryId\" IS NOT NULL OR EXISTS (SELECT 1 FROM public.\"DormitoryHistory\" dh WHERE dh.\"studentId\" = \"Student\".id)) TO STDOUT WITH CSV" > "$work/p_students.csv"
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c "\copy (SELECT id, status::text FROM public.\"Absence\") TO STDOUT WITH CSV" > "$work/p_absence.csv"
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c "\copy (SELECT id, status::text FROM public.\"TeacherAbsence\") TO STDOUT WITH CSV" > "$work/p_tabsence.csv"
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c "\copy (SELECT id, score, passed, \"attemptNumber\" FROM public.\"Test\") TO STDOUT WITH CSV" > "$work/p_test.csv"
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c "\copy (SELECT id, role::text FROM public.\"PositionHistoryLeadership\") TO STDOUT WITH CSV" > "$work/p_ldr.csv"
run_psql_url "$source_url" -X -q -v ON_ERROR_STOP=1 -c "\copy (SELECT id, COALESCE(\"avgScore\"::text,''), COALESCE(nps::text,'') FROM public.\"Response\") TO STDOUT WITH CSV" > "$work/p_resp.csv"

{
  cat <<'SQL'
BEGIN;
CREATE TEMP TABLE p_students (legacy_id text, nis text, group_scope text, status text) ON COMMIT DROP;
CREATE TEMP TABLE p_absence (legacy_id text, status text) ON COMMIT DROP;
CREATE TEMP TABLE p_tabsence (legacy_id text, status text) ON COMMIT DROP;
CREATE TEMP TABLE p_test (legacy_id text, score double precision, passed boolean, attempt_number integer) ON COMMIT DROP;
CREATE TEMP TABLE p_ldr (legacy_id text, role text) ON COMMIT DROP;
CREATE TEMP TABLE p_resp (legacy_id text, avg_score_text text, nps_text text) ON COMMIT DROP;
COPY p_students FROM STDIN WITH CSV;
SQL
  cat "$work/p_students.csv"
  printf '\\.\nCOPY p_absence FROM STDIN WITH CSV;\n'
  cat "$work/p_absence.csv"
  printf '\\.\nCOPY p_tabsence FROM STDIN WITH CSV;\n'
  cat "$work/p_tabsence.csv"
  printf '\\.\nCOPY p_test FROM STDIN WITH CSV;\n'
  cat "$work/p_test.csv"
  printf '\\.\nCOPY p_ldr FROM STDIN WITH CSV;\n'
  cat "$work/p_ldr.csv"
  printf '\\.\nCOPY p_resp FROM STDIN WITH CSV;\n'
  cat "$work/p_resp.csv"
  printf '\\.\n'
  cat <<'SQL'
DO $$
DECLARE
  mismatches integer;
BEGIN
  SELECT count(*) INTO mismatches FROM p_students s LEFT JOIN academic_students t ON t.legacy_id = s.legacy_id
   WHERE t.id IS NULL OR ROW(t.nis, t.group_scope, t.status) IS DISTINCT FROM ROW(s.nis, s.group_scope, s.status);
  IF mismatches > 0 THEN RAISE EXCEPTION 'Row-by-row Student value mismatch: %', mismatches; END IF;
  SELECT count(*) INTO mismatches FROM p_absence s LEFT JOIN academic_legacy_attendance_records t ON t.legacy_id = s.legacy_id
   WHERE t.id IS NULL OR t.status IS DISTINCT FROM s.status;
  IF mismatches > 0 THEN RAISE EXCEPTION 'Row-by-row Absence value mismatch: %', mismatches; END IF;
  SELECT count(*) INTO mismatches FROM p_tabsence s LEFT JOIN academic_legacy_teacher_attendance_records t ON t.legacy_id = s.legacy_id
   WHERE t.id IS NULL OR t.source_status IS DISTINCT FROM s.status;
  IF mismatches > 0 THEN RAISE EXCEPTION 'Row-by-row TeacherAbsence value mismatch: %', mismatches; END IF;
  SELECT count(*) INTO mismatches FROM p_test s LEFT JOIN academic_exam_results t ON t.legacy_id = s.legacy_id
   WHERE t.id IS NULL OR abs(t.score - s.score) > 0.0001 OR t.passed IS DISTINCT FROM s.passed OR t.attempt_number IS DISTINCT FROM s.attempt_number;
  IF mismatches > 0 THEN RAISE EXCEPTION 'Row-by-row Test value mismatch: %', mismatches; END IF;
  SELECT count(*) INTO mismatches FROM leadership_assignments t JOIN p_ldr s ON s.legacy_id = t.legacy_id
   WHERE t.role IS DISTINCT FROM s.role;
  IF mismatches > 0 THEN RAISE EXCEPTION 'Row-by-row Leadership role mismatch: %', mismatches; END IF;
  SELECT count(*) INTO mismatches FROM p_resp s LEFT JOIN survey_responses t ON t.legacy_id = s.legacy_id
   WHERE t.id IS NULL
      OR (NULLIF(s.avg_score_text,'')::double precision IS DISTINCT FROM t.avg_score AND abs(COALESCE(NULLIF(s.avg_score_text,'')::double precision,0) - COALESCE(t.avg_score,0)) > 0.0001)
      OR NULLIF(s.nps_text,'')::integer IS DISTINCT FROM t.nps;
  IF mismatches > 0 THEN RAISE EXCEPTION 'Row-by-row Survey Response value mismatch: %', mismatches; END IF;
  IF EXISTS (SELECT 1 FROM academic_legacy_permits p JOIN identity_users u ON u.id = p.created_by_user_id JOIN identity_roles r ON r.id = u.role_id WHERE r.name IN ('KEAMANAN', 'KESEHATAN')) THEN
    RAISE EXCEPTION 'Uncleaned KEAMANAN/KESEHATAN legacy permits found!';
  END IF;
  IF (SELECT count(*) FROM survey_periods WHERE is_active = true) > 1 THEN RAISE EXCEPTION 'More than 1 active survey period!'; END IF;
  IF EXISTS (SELECT student_id FROM security_gate_passes WHERE returned_at IS NULL GROUP BY student_id HAVING count(*) > 1) THEN RAISE EXCEPTION 'Duplicate active security gate passes!'; END IF;
  IF EXISTS (SELECT student_id FROM health_visits WHERE returned_at IS NULL GROUP BY student_id HAVING count(*) > 1) THEN RAISE EXCEPTION 'Duplicate active UKS visits!'; END IF;
  IF EXISTS (SELECT group_id, term_id FROM leadership_assignments WHERE role = 'CHAIRMAN' GROUP BY group_id, term_id HAVING count(*) > 1) THEN RAISE EXCEPTION 'Duplicate leadership chairman!'; END IF;
  IF EXISTS (SELECT student_id, term_id FROM leadership_assignments GROUP BY student_id, term_id HAVING count(*) > 1) THEN RAISE EXCEPTION 'Duplicate leadership assignment in same term!'; END IF;
END $$;
COMMIT;
SQL
} | run_psql_url "$target_url" -X -q -v ON_ERROR_STOP=1 >/dev/null
printf '19-metric parity, 6 row-by-row checks, and 6 DB invariants passed (students=%s, schedules=%s, exams=%s, security=%s, health=%s).\n' \
  "$tgt_students" "$tgt_schedules" "$tgt_exam_reg" "$tgt_sec" "$tgt_health"

if [ "$reconcile_mode" != none ]; then
  printf '=== [7/7] Running reconciliation (%s) ===\n' "$reconcile_mode"
  if [ "$reconcile_mode" = 'preset:final-putra-cutover' ]; then
    manifest_b64=$(printf '{"version":1,"autoOnboardSingleGroupActiveTeachers":true,"applyFinalPutraCutoverRules":true,"accounts":[]}' | base64 -w0)
  else
    manifest_b64=$(base64 -w0 < "$manifest_arg")
  fi
  run_psql_url "$target_url" -X -v ON_ERROR_STOP=1 -v manifest_b64="$manifest_b64" < "$root/rewrite/migration/reconcile-and-activate.sql" >/dev/null
else
  printf '=== [7/7] Skipped reconciliation (--no-reconcile) ===\n'
fi

summary=$(run_psql_url "$target_url" -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -c "
  SELECT
    (SELECT count(*) FROM identity_users),
    (SELECT count(*) FROM identity_users WHERE enabled),
    (SELECT count(*) FROM academic_students),
    (SELECT count(*) FROM academic_schedule_versions WHERE active),
    (SELECT count(*) FROM academic_sks_versions WHERE deleted_at IS NULL AND valid_to IS NOT NULL AND valid_to < valid_from),
    (SELECT count(*) FROM access_role_permissions arp JOIN identity_roles r ON r.id = arp.role_id WHERE r.name = 'ADMIN'),
    (SELECT count(*) FROM access_permissions);")
printf 'Direct cutover completed (%s:%s/%s). Summary (users|enabled|students|active_schedules|unarchived_inverted_sks|admin_perms|total_perms) = %s\n' \
  "$target_host" "$target_port" "$target_db" "$summary"
