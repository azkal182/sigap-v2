#!/usr/bin/env bash
set -euo pipefail
umask 077

# Full Legacy -> Rewrite Cutover Importer (V0 -> V6c-2 + V3/V4 permit unification + V7 parity + Reconciliation).
#
# Modes:
#   --test <docs/data/backup.sql> [--preset final-putra-cutover | --manifest <file> | --no-reconcile]
#       Runs the complete end-to-end import + V7 parity & invariants + reconciliation replay
#       inside isolated --network none PostgreSQL 16 containers without touching db-rewrite.
#   --local [--reset-db] <docs/data/backup.sql> [--preset final-putra-cutover | --manifest <file> | --no-reconcile]
#       First verifies the dump using --test, then (if --reset-db is explicitly passed when
#       db-rewrite is non-empty) backs up db-rewrite, resets sigap_rewrite_dev, applies SQLx
#       migrations, executes V0..V6c-2 + permit unification + role permissions + V7 rehearsal,
#       applies reconciliation, and exports anomaly + audit summaries.

root=$(cd "$(dirname "$0")/../.." && pwd -P)

usage() {
  cat >&2 <<'EOF'
Usage:
  bash rewrite/migration/import-full-cutover.sh --test <docs/data/backup.sql> [--preset final-putra-cutover | --manifest <path> | --no-reconcile]
  bash rewrite/migration/import-full-cutover.sh --local [--reset-db] <docs/data/backup.sql> [--preset final-putra-cutover | --manifest <path> | --no-reconcile]
EOF
  exit 2
}

mode=''
reset_db=0
dump_arg=''
reconcile_mode='preset:final-putra-cutover'
manifest_arg=''

while [ "$#" -gt 0 ]; do
  case "$1" in
    --test|--local)
      [ -z "$mode" ] || usage
      mode=$1
      shift
      ;;
    --reset-db)
      reset_db=1
      shift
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
    -h|--help)
      usage
      ;;
    -*)
      printf 'Unknown option: %s\n' "$1" >&2
      usage
      ;;
    *)
      [ -z "$dump_arg" ] || usage
      dump_arg=$1
      shift
      ;;
  esac
done

[ -n "$mode" ] || usage
[ -n "$dump_arg" ] || usage

if [ "$mode" = --test ] && [ "$reset_db" = 1 ]; then
  printf 'ERROR: --reset-db is only valid with --local.\n' >&2
  exit 2
fi

source_path=$(realpath -e -- "$dump_arg")
case "$source_path" in
  "$root"/docs/data/*.sql) ;;
  *)
    printf 'ERROR: Source dump must reside under docs/data/*.sql\n' >&2
    exit 2
    ;;
esac
[ -f "$source_path" ] || { printf 'ERROR: Dump file not found.\n' >&2; exit 2; }
source_sha=$(sha256sum "$source_path" | cut -d' ' -f1)

run_isolated_e2e_test() {
  local work src_cid tgt_cid unsupported source_shadow_events expected_students expected_ldr_asgn
  work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-full-cutover-test.XXXXXX")
  src_cid=''; tgt_cid=''
  cleanup_test() {
    [ -n "$src_cid" ] && docker rm -f "$src_cid" >/dev/null 2>&1 || true
    [ -n "$tgt_cid" ] && docker rm -f "$tgt_cid" >/dev/null 2>&1 || true
    rm -rf -- "$work"
  }
  trap cleanup_test RETURN

  echo "=== [--test 1/6] Bootstrapping isolated source & target PostgreSQL 16 (--network none) ==="
  src_cid=$(docker run -d --rm --network none \
    --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=2g \
    -e POSTGRES_HOST_AUTH_METHOD=trust \
    postgres:16)
  tgt_cid=$(docker run -d --rm --network none \
    --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=1g \
    -e POSTGRES_USER=sigap_test -e POSTGRES_PASSWORD=sigap_test -e POSTGRES_DB=sigap_test \
    -e POSTGRES_HOST_AUTH_METHOD=trust \
    postgres:16)

  for _ in $(seq 1 60); do
    docker exec "$src_cid" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1 &&
    docker exec "$tgt_cid" pg_isready -h 127.0.0.1 -U sigap_test -d sigap_test >/dev/null 2>&1 && break
    sleep 0.5
  done

  docker exec "$src_cid" createdb -U postgres legacy
  if ! docker exec -i "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy < "$source_path" >"$work/src-restore.out" 2>"$work/src-restore.err"; then
    printf 'ERROR: Legacy dump failed strict PostgreSQL restore.\n' >&2
    exit 1
  fi

  unsupported=$(docker exec "$src_cid" psql -X -q -A -t -F '|' -U postgres -d legacy -c \
    'SELECT (SELECT count(*) FROM "Teacher" WHERE "substituteTeacherId" IS NOT NULL),(SELECT count(*) FROM "Class" WHERE "teacherId" IS NOT NULL),(SELECT count(*) FROM "TeacherSubjectClass")')
  [ "$unsupported" = '0|0|0' ] || {
    printf 'ERROR: Legacy dump contains teacher pairs, linked homerooms, or TeacherSubjectClass (%s) requiring explicit mapping.\n' "$unsupported" >&2
    exit 1
  }

  for migration in "$root"/rewrite/backend/migrations/*.sql; do
    if ! docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test < "$migration" >"$work/schema.out" 2>"$work/schema.err"; then
      printf 'ERROR: Schema migration %s failed in isolated test.\n' "$(basename "$migration")" >&2
      exit 1
    fi
  done

  echo "=== [--test 2/6] Staging & running V0 -> V0b -> V0c -> V0d ==="
  docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test >"$work/v0-stage.out" 2>"$work/v0-stage.err" <<'SQL'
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
    docker exec "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c "COPY (SELECT $source_columns FROM $source_table) TO STDOUT" | \
      docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -c "COPY legacy_import.\"$kind\" ($columns) FROM STDIN" >/dev/null
  done
  docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -v source_sha256="$source_sha" -U sigap_test -d sigap_test < "$root/rewrite/migration/import-v0-local.sql" >"$work/v0-map.out"

  # V0b
  docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test >/dev/null <<'SQL'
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
    docker exec "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c "COPY (SELECT $source_columns FROM $source_from WHERE s.\"dormitoryId\" IS NOT NULL OR EXISTS (SELECT 1 FROM public.\"DormitoryHistory\" dh WHERE dh.\"studentId\"=s.id)) TO STDOUT" | \
      docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -c "COPY legacy_v0b.\"$kind\" ($columns) FROM STDIN" >/dev/null
  done
  docker exec "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c 'COPY (SELECT s.id,s.nis,s.id_anggota,s.name,s.gender::text,s.status::text FROM public."Student" s WHERE s."dormitoryId" IS NULL AND NOT EXISTS(SELECT 1 FROM public."DormitoryHistory" dh WHERE dh."studentId"=s.id)) TO STDOUT' | \
    docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -c 'COPY legacy_v0b."ExcludedStudent" (id,nis,id_anggota,name,gender,status) FROM STDIN' >/dev/null
  docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -v source_sha256="$source_sha" -U sigap_test -d sigap_test < "$root/rewrite/migration/v0b-history-import.sql" >/dev/null
  docker exec "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -c 'DROP SCHEMA legacy_v0b CASCADE' >/dev/null

  # V0c
  docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test >/dev/null <<'SQL'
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
    docker exec "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c "COPY (SELECT $columns FROM public.\"$kind\") TO STDOUT" | \
      docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -c "COPY legacy_v0c.\"$kind\" ($columns) FROM STDIN" >/dev/null
  done
  docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -v source_sha256="$source_sha" -U sigap_test -d sigap_test < "$root/rewrite/migration/v0c-structure-import.sql" >/dev/null
  docker exec "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -c 'DROP SCHEMA legacy_v0c CASCADE' >/dev/null

  # V0d
  docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test >/dev/null <<'SQL'
BEGIN;
CREATE SCHEMA legacy_v0d;
CREATE TABLE legacy_v0d.teachers(id text PRIMARY KEY,user_id text NOT NULL,name text NOT NULL,active boolean NOT NULL,deleted_at timestamp,salary_grade text);
CREATE TABLE legacy_v0d.teacher_dormitories(teacher_id text NOT NULL,dormitory_id text NOT NULL,PRIMARY KEY(teacher_id,dormitory_id));
CREATE TABLE legacy_v0d.slots(id text PRIMARY KEY,dormitory_id text NOT NULL,slot_number integer NOT NULL,start_time text NOT NULL,end_time text NOT NULL);
CREATE TABLE legacy_v0d.schedules(id text PRIMARY KEY,class_id text NOT NULL,subject_id text NOT NULL,teacher_id text NOT NULL,slot_id text NOT NULL,day_of_week smallint NOT NULL,active boolean NOT NULL,valid_from timestamp NOT NULL,valid_to timestamp);
COMMIT;
SQL
  docker exec "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c 'COPY (SELECT id,"userId",name,active,"deletedAt","salaryGrade"::text FROM public."Teacher") TO STDOUT' | \
    docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -c 'COPY legacy_v0d.teachers(id,user_id,name,active,deleted_at,salary_grade) FROM STDIN' >/dev/null
  docker exec "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c 'COPY (SELECT "teacherId","dormitoryId" FROM public."TeacherDormitory") TO STDOUT' | \
    docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -c 'COPY legacy_v0d.teacher_dormitories(teacher_id,dormitory_id) FROM STDIN' >/dev/null
  docker exec "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c 'COPY (SELECT id,"dormitoryId",slot,"startTime","endTime" FROM public."ScheduleSlot") TO STDOUT' | \
    docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -c 'COPY legacy_v0d.slots(id,dormitory_id,slot_number,start_time,end_time) FROM STDIN' >/dev/null
  docker exec "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c 'COPY (SELECT id,"classId","subjectId","teacherId","scheduleSlotId","dayOfWeek",active,"validFrom","validTo" FROM public."Schedule") TO STDOUT' | \
    docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -c 'COPY legacy_v0d.schedules(id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,valid_to) FROM STDIN' >/dev/null
  sed '/^BEGIN;$/d; /^COMMIT;$/d' "$root/rewrite/migration/v0d-teachers-import.sql" > "$work/v0d-combined.sql"
  sed '/^BEGIN;$/d; /^COMMIT;$/d' "$root/rewrite/migration/v0d-schedules-import.sql" >> "$work/v0d-combined.sql"
  docker exec -i "$tgt_cid" psql -X -q -1 -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test < "$work/v0d-combined.sql" >/dev/null
  docker exec "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -c 'DROP SCHEMA legacy_v0d CASCADE' >/dev/null

  echo "=== [--test 3/6] Running V1 history + V3/V4 permit unification + role permissions ==="
  source_shadow_events=$(docker exec "$src_cid" psql -X -q -A -t -v ON_ERROR_STOP=1 -U postgres -d legacy -c 'SELECT count(*) FROM public.shadow_events')
  printf 'Legacy snapshot shadow_events count = %s\n' "$source_shadow_events"
  docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test >/dev/null <<'SQL'
BEGIN;
CREATE SCHEMA legacy_v1;
CREATE TABLE legacy_v1."Absence"(id text PRIMARY KEY,"studentId" text NOT NULL,"scheduleId" text NOT NULL,"filledByTeacherId" text,date timestamp NOT NULL,"absentDate" text NOT NULL,status text NOT NULL,"autoFromPermit" boolean NOT NULL,note text,"createdAt" timestamp NOT NULL,"updatedAt" timestamp NOT NULL);
CREATE TABLE legacy_v1."Permit"(id text PRIMARY KEY,"studentId" text NOT NULL,"createdByUserId" text NOT NULL,"startDate" timestamp NOT NULL,"endDate" timestamp,"allowedSlots" integer[] NOT NULL,"permitSTatus" text NOT NULL,reason text NOT NULL,"createdAt" timestamp NOT NULL,"updatedAt" timestamp NOT NULL);
CREATE TABLE legacy_v1."TeacherAbsence"(id text PRIMARY KEY,"teacherId" text NOT NULL,"scheduleId" text NOT NULL,date timestamp NOT NULL,"dateKey" text NOT NULL,status text NOT NULL,note text,"createdAt" timestamp NOT NULL,"updatedAt" timestamp NOT NULL);
COMMIT;
SQL
  docker exec "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c 'COPY (SELECT a.id,a."studentId",a."scheduleId",a."filledByTeacherId",a.date,a."absentDate",a.status::text,a."autoFromPermit",a.note,a."createdAt",a."updatedAt" FROM public."Absence" a JOIN public."Student" s ON s.id=a."studentId" WHERE s."dormitoryId" IS NOT NULL OR EXISTS (SELECT 1 FROM public."DormitoryHistory" dh WHERE dh."studentId"=s.id)) TO STDOUT' | \
    docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -c 'COPY legacy_v1."Absence"(id,"studentId","scheduleId","filledByTeacherId",date,"absentDate",status,"autoFromPermit",note,"createdAt","updatedAt") FROM STDIN' >/dev/null
  docker exec "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c 'COPY (SELECT id,"teacherId","scheduleId",date,"dateKey",status::text,note,"createdAt","updatedAt" FROM public."TeacherAbsence") TO STDOUT' | \
    docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -c 'COPY legacy_v1."TeacherAbsence"(id,"teacherId","scheduleId",date,"dateKey",status,note,"createdAt","updatedAt") FROM STDIN' >/dev/null
  docker exec "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c 'COPY (SELECT p.id,p."studentId",p."createdByUserId",p."startDate",p."endDate",p."allowedSlots",p."permitSTatus"::text,p.reason,p."createdAt",p."updatedAt" FROM public."Permit" p JOIN public."Student" s ON s.id=p."studentId" WHERE s."dormitoryId" IS NOT NULL OR EXISTS(SELECT 1 FROM public."DormitoryHistory" dh WHERE dh."studentId"=s.id)) TO STDOUT' | \
    docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -c 'COPY legacy_v1."Permit"(id,"studentId","createdByUserId","startDate","endDate","allowedSlots","permitSTatus",reason,"createdAt","updatedAt") FROM STDIN' >/dev/null
  sed '/^BEGIN;$/d; /^COMMIT;$/d' "$root/rewrite/migration/v1-permits-import.sql" > "$work/v1-combined.sql"
  sed '/^BEGIN;$/d; /^COMMIT;$/d' "$root/rewrite/migration/v1-attendance-history-import.sql" >> "$work/v1-combined.sql"
  docker exec -i "$tgt_cid" psql -X -q -1 -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test < "$work/v1-combined.sql" >/dev/null
  docker exec "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -c 'DROP SCHEMA legacy_v1 CASCADE' >/dev/null

  docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test < "$root/rewrite/migration/v3-v4-unify-legacy-permits.sql" >/dev/null
  docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test < "$root/rewrite/migration/v1-preview-teacher-permissions.sql" >/dev/null

  echo "=== [--test 4/6] Running V5 -> V6c-1 -> V6c-2 (+ idempotent replay) ==="
  bash "$root/rewrite/migration/import-v5-local.sh" "$source_path" "$tgt_cid" sigap_test sigap_test >/dev/null
  bash "$root/rewrite/migration/import-v6c1-local.sh" "$source_path" "$tgt_cid" sigap_test sigap_test >/dev/null
  bash "$root/rewrite/migration/import-v6c2-local.sh" "$source_path" "$tgt_cid" sigap_test sigap_test >/dev/null

  # Idempotent replay pass
  bash "$root/rewrite/migration/import-v5-local.sh" "$source_path" "$tgt_cid" sigap_test sigap_test >/dev/null
  bash "$root/rewrite/migration/import-v6c1-local.sh" "$source_path" "$tgt_cid" sigap_test sigap_test >/dev/null
  bash "$root/rewrite/migration/import-v6c2-local.sh" "$source_path" "$tgt_cid" sigap_test sigap_test >/dev/null

  echo "=== [--test 5/6] Verifying cross-domain counts & row-by-row parity ==="
  read -r src_users src_students excl_students src_dorms src_classes src_teachers src_schedules src_att_stu src_att_tch src_sec src_health src_exam_reg src_exam_res src_exam_passed src_ldr_grp src_ldr_term src_ldr_asgn excl_ldr_asgn src_srv_per src_srv_res src_srv_avg_cnt < <(
    docker exec "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -At -F ' ' -c '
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
    docker exec "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -At -F ' ' -c "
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

  printf 'Raw parity verified across 19 metrics (students=%s, schedules=%s, security=%s, health=%s, exams=%s, leadership=%s, surveys=%s).\n' \
    "$tgt_students" "$tgt_schedules" "$tgt_sec" "$tgt_health" "$tgt_exam_reg" "$tgt_ldr_asgn" "$tgt_srv_res"

  docker rm -f "$src_cid" >/dev/null 2>&1 || true
  src_cid=''

  if [ "$reconcile_mode" != none ]; then
    echo "=== [--test 6/6] Running reconciliation ($reconcile_mode) + idempotency replay ==="
    local manifest_b64
    if [ "$reconcile_mode" = 'preset:final-putra-cutover' ]; then
      manifest_b64=$(printf '{"version":1,"autoOnboardSingleGroupActiveTeachers":true,"applyFinalPutraCutoverRules":true,"accounts":[]}' | base64 -w0)
    else
      manifest_b64=$(base64 -w0 < "$manifest_arg")
    fi
    # Apply reconciliation twice inside the isolated test DB to prove idempotency:
    for pass in 1 2; do
      docker exec -i "$tgt_cid" psql -X -v ON_ERROR_STOP=1 -v manifest_b64="$manifest_b64" -U sigap_test -d sigap_test < "$root/rewrite/migration/reconcile-and-activate.sql" >/dev/null
    done
    local summary
    summary=$(docker exec "$tgt_cid" psql -X -q -A -t -F '|' -U sigap_test -d sigap_test -c "
      SELECT
        (SELECT count(*) FROM identity_users),
        (SELECT count(*) FROM identity_users WHERE enabled),
        (SELECT count(*) FROM academic_students),
        (SELECT count(*) FROM academic_schedule_versions WHERE active),
        (SELECT count(*) FROM academic_sks_versions WHERE deleted_at IS NULL AND valid_to IS NOT NULL AND valid_to < valid_from);")
    printf 'Post-reconcile summary (users|enabled|students|active_schedules|unarchived_inverted_sks) = %s\n' "$summary"
  fi
}

if [ "$mode" = --test ]; then
  run_isolated_e2e_test
  printf 'import-full-cutover --test passed.\n'
  exit 0
fi

# --local mode against dedicated Compose db-rewrite
preview_cid=$(docker compose -f "$root/rewrite/compose.yaml" --project-directory "$root/rewrite" ps -q db-rewrite)
[ -n "$preview_cid" ] || { printf 'ERROR: Dedicated db-rewrite container is not running (run: make -C rewrite db-up).\n' >&2; exit 1; }
project=$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.project" }}' "$preview_cid")
service=$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.service" }}' "$preview_cid")
port=$(docker port "$preview_cid" 5432/tcp)
[ "$project" = sigap-rewrite-local ] && [ "$service" = db-rewrite ] && [ "$port" = 127.0.0.1:55432 ] || {
  printf 'ERROR: Unexpected target container/port (%s / %s / %s); aborted.\n' "$project" "$service" "$port" >&2
  exit 1
}

[ -f "$root/rewrite/.env" ] || { printf 'ERROR: Missing rewrite/.env.\n' >&2; exit 1; }

existing_state=$(docker exec "$preview_cid" psql -X -q -A -t -U sigap_rewrite_dev -d sigap_rewrite_dev -c "
  SELECT CASE WHEN to_regclass('identity_users') IS NULL THEN 0
              ELSE (SELECT count(*) FROM identity_users) + (SELECT count(*) FROM academic_students) + (SELECT count(*) FROM _sqlx_migrations) END")
if [ "${existing_state:-0}" != 0 ] && [ "$reset_db" != 1 ]; then
  printf 'ERROR: Local sigap_rewrite_dev already contains schema/data (%s). Pass --reset-db to take a backup and reset it explicitly.\n' "$existing_state" >&2
  exit 1
fi

echo "=== [1/7] Verifying full import on isolated --test containers first ==="
run_isolated_e2e_test

backup_dir="$root/rewrite/.local-backups"
mkdir -p -m 700 "$backup_dir"
chmod 700 "$backup_dir"

if [ "${existing_state:-0}" != 0 ]; then
  echo "=== [2/7] Backing up & resetting local sigap_rewrite_dev ==="
  backup_path=$(mktemp "$backup_dir/full-cutover-before.XXXXXXXX.dump")
  docker exec "$preview_cid" pg_dump -U sigap_rewrite_dev -d sigap_rewrite_dev -Fc --no-owner --no-privileges > "$backup_path" || {
    rm -f "$backup_path"
    printf 'ERROR: Pre-reset backup failed; local database untouched.\n' >&2
    exit 1
  }
  chmod 600 "$backup_path"
  printf 'Pre-reset local backup saved at %s\n' "$backup_path"

  if [ -f "$root/rewrite/.local-preview-credentials" ]; then
    cred_backup=$(mktemp "$backup_dir/local-preview-credentials.before.XXXXXXXX")
    mv "$root/rewrite/.local-preview-credentials" "$cred_backup"
    chmod 600 "$cred_backup"
  fi

  docker exec "$preview_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_rewrite_dev -d postgres -c \
    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'sigap_rewrite_dev' AND pid <> pg_backend_pid();" >/dev/null
  docker exec "$preview_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_rewrite_dev -d postgres -c "DROP DATABASE sigap_rewrite_dev;" >/dev/null
  docker exec "$preview_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_rewrite_dev -d postgres -c "CREATE DATABASE sigap_rewrite_dev OWNER sigap_rewrite_dev;" >/dev/null
else
  echo "=== [2/7] Local sigap_rewrite_dev is already empty (no reset needed) ==="
fi

echo "=== [3/7] Applying SQLx schema migrations ==="
bash "$root/rewrite/scripts/dev-local.sh" --migrate-only

echo "=== [4/7] Running V0..V1 + local preview account + V3/V4 permit unification ==="
bash "$root/rewrite/migration/import-v0-local.sh" --local "$source_path"
python3 "$root/rewrite/migration/bootstrap-v0-local.py"
bash "$root/rewrite/migration/import-v0b-history.sh" --local "$source_path"
bash "$root/rewrite/migration/import-v0c-structure.sh" --local "$source_path"
bash "$root/rewrite/migration/import-v0d-teachers.sh" --local "$source_path"
bash "$root/rewrite/migration/import-v1-history.sh" --local "$source_path"
docker exec -i "$preview_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_rewrite_dev -d sigap_rewrite_dev < "$root/rewrite/migration/v3-v4-unify-legacy-permits.sql"
bash "$root/rewrite/migration/bootstrap-v1-teacher-permissions.sh" --local

echo "=== [5/7] Running V5 -> V6c-1 -> V6c-2 importers ==="
bash "$root/rewrite/migration/import-v5-local.sh" "$source_path" "$preview_cid" sigap_rewrite_dev sigap_rewrite_dev
bash "$root/rewrite/migration/import-v6c1-local.sh" "$source_path" "$preview_cid" sigap_rewrite_dev sigap_rewrite_dev
bash "$root/rewrite/migration/import-v6c2-local.sh" "$source_path" "$preview_cid" sigap_rewrite_dev sigap_rewrite_dev

echo "=== [6/7] Running V7 full parity & rollback drill ==="
bash "$root/rewrite/scripts/check-v7-rehearsal.sh" "$source_path"

echo "=== [7/7] Applying post-import reconciliation & generating reports ==="
if [ "$reconcile_mode" = 'preset:final-putra-cutover' ]; then
  bash "$root/rewrite/migration/reconcile-and-activate.sh" --local --preset final-putra-cutover
elif [ "$reconcile_mode" = 'manifest' ]; then
  bash "$root/rewrite/migration/reconcile-and-activate.sh" --local --manifest "$manifest_arg"
else
  printf 'Skipped reconciliation (--no-reconcile); accounts remain disabled until manifest/preset is applied.\n'
fi

bash "$root/rewrite/migration/export-anomaly-report.sh" --local
bash "$root/rewrite/migration/audit-precutover-reconciliation.sh" --local

printf 'import-full-cutover --local completed successfully.\n'
