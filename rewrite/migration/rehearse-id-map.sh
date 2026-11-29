#!/usr/bin/env bash
# Disposable container only. Never accepts a database URL or existing target.
set -euo pipefail
umask 077

if [ "$#" -ne 1 ]; then
  printf 'Usage: bash rewrite/migration/rehearse-id-map.sh <local-dump.sql>\n' >&2
  exit 2
fi
repo_dir=$(cd "$(dirname "$0")/../.." && pwd -P)
dump_path=$(realpath -e -- "$1")
case "$dump_path" in
  "$repo_dir"/docs/data/*.sql|"$repo_dir"/rewrite/migration/fixtures/*.sql) ;;
  *) printf 'Source must be a local SQL dump in docs/data or a synthetic fixture.\n' >&2; exit 2 ;;
esac
[ -f "$dump_path" ] || { printf 'Source is not a file.\n' >&2; exit 2; }
if [ "${SIGAP_REHEARSAL_CORRUPT_FIXTURE:-0}" = 1 ] && \
   { [ "$dump_path" != "$repo_dir/rewrite/migration/fixtures/domain-target.sql" ] || [ "${SIGAP_REHEARSAL_TARGET:-0}" != 1 ]; }; then
  printf 'Corruption test is only allowed on the synthetic target fixture.\n' >&2
  exit 2
fi
if [ "${SIGAP_REHEARSAL_CORRUPT_HISTORY:-0}" = 1 ] && \
   { [ "$dump_path" != "$repo_dir/rewrite/migration/fixtures/domain-target.sql" ] || [ "${SIGAP_REHEARSAL_HISTORY:-0}" != 1 ]; }; then
  printf 'History corruption test is only allowed on the synthetic history fixture.\n' >&2
  exit 2
fi
if [ "${SIGAP_REHEARSAL_CORRUPT_ACCESS:-0}" = 1 ] && \
   { [ "$dump_path" != "$repo_dir/rewrite/migration/fixtures/domain-target.sql" ] || [ "${SIGAP_REHEARSAL_ACCESS:-0}" != 1 ]; }; then
  printf 'Access corruption test is only allowed on the synthetic access fixture.\n' >&2
  exit 2
fi
if [ "${SIGAP_REHEARSAL_CORRUPT_STRUCTURE:-0}" = 1 ] && \
   { [ "$dump_path" != "$repo_dir/rewrite/migration/fixtures/domain-target.sql" ] || [ "${SIGAP_REHEARSAL_STRUCTURE:-0}" != 1 ]; }; then
  printf 'Structure corruption test is only allowed on the synthetic structure fixture.\n' >&2
  exit 2
fi
if [ "${SIGAP_REHEARSAL_CORRUPT_REMAINDER:-0}" = 1 ] && \
   { [ "$dump_path" != "$repo_dir/rewrite/migration/fixtures/domain-target.sql" ] || [ "${SIGAP_REHEARSAL_REMAINDER:-0}" != 1 ]; }; then
  printf 'Archive corruption test is only allowed on the synthetic fixture.\n' >&2
  exit 2
fi
command -v docker >/dev/null || { printf 'Docker is required.\n' >&2; exit 1; }
image=${SIGAP_REHEARSAL_IMAGE:-postgres:16}
case "$image" in postgres:16|postgres:17-alpine) ;; *) printf 'Unsupported rehearsal image.\n' >&2; exit 2 ;; esac
docker image inspect "$image" >/dev/null 2>&1 || { printf 'Selected image is unavailable locally; runner does not pull images.\n' >&2; exit 1; }

work_dir=$(mktemp -d "${TMPDIR:-/tmp}/sigap-migration-rehearsal.XXXXXX")
container_id=''
cleanup() {
  if [ -n "$container_id" ]; then docker rm -f "$container_id" >/dev/null 2>&1 || true; fi
  rm -rf -- "$work_dir"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

container_id=$(docker run --detach --rm --network none \
  --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=2g \
  --env POSTGRES_HOST_AUTH_METHOD=trust \
  --label sigap.migration-rehearsal=ephemeral "$image")

ready=0
for _ in $(seq 1 60); do
  if docker exec "$container_id" pg_isready -U postgres >/dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
if [ "$ready" != 1 ]; then printf 'Disposable database did not become ready.\n' >&2; exit 1; fi
docker exec "$container_id" createdb -U postgres sigap_rehearsal
if ! docker exec -i "$container_id" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_rehearsal \
    < "$dump_path" >"$work_dir/restore.out" 2>"$work_dir/restore.err"; then
  printf 'Restore failed; details suppressed because they may contain private data.\n' >&2
  exit 1
fi
printf 'restore_ok\n'
for pass in 1 2; do
  printf 'mapping_pass|%s\n' "$pass"
  if ! docker exec -i "$container_id" psql -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -U postgres -d sigap_rehearsal \
      < "$repo_dir/rewrite/migration/rehearsal-id-map.sql" 2>"$work_dir/rehearsal.err"; then
    if grep -qi 'No space left on device' "$work_dir/rehearsal.err"; then printf 'Disposable database storage exhausted.\n' >&2; fi
    printf 'ID mapping rehearsal failed; details suppressed because they may contain private data.\n' >&2
    exit 1
  fi
  if [ "${SIGAP_REHEARSAL_TARGET:-0}" = 1 ]; then
    printf 'target_pass|%s\n' "$pass"
    if ! docker exec -i "$container_id" psql -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -U postgres -d sigap_rehearsal \
        < "$repo_dir/rewrite/migration/rehearsal-domain-target.sql" 2>"$work_dir/target.err"; then
      if grep -qi 'No space left on device' "$work_dir/target.err"; then printf 'Disposable database storage exhausted.\n' >&2; fi
      printf 'Target domain rehearsal failed; details suppressed because they may contain private data.\n' >&2
      exit 1
    fi
  fi
  if [ "${SIGAP_REHEARSAL_HISTORY:-0}" = 1 ]; then
    if [ "${SIGAP_REHEARSAL_TARGET:-0}" != 1 ]; then
      printf 'History rehearsal requires SIGAP_REHEARSAL_TARGET=1.\n' >&2
      exit 2
    fi
    printf 'history_pass|%s\n' "$pass"
    if ! docker exec -i "$container_id" psql -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -U postgres -d sigap_rehearsal \
        < "$repo_dir/rewrite/migration/rehearsal-history-target.sql" 2>"$work_dir/history.err"; then
      if grep -qi 'No space left on device' "$work_dir/history.err"; then printf 'Disposable database storage exhausted.\n' >&2; fi
      printf 'History rehearsal failed; details suppressed because they may contain private data.\n' >&2
      exit 1
    fi
  fi
  if [ "${SIGAP_REHEARSAL_ACCESS:-0}" = 1 ]; then
    if [ "${SIGAP_REHEARSAL_HISTORY:-0}" != 1 ]; then
      printf 'Access rehearsal requires target and history rehearsals.\n' >&2
      exit 2
    fi
    printf 'access_pass|%s\n' "$pass"
    if ! docker exec -i "$container_id" psql -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -U postgres -d sigap_rehearsal \
        < "$repo_dir/rewrite/migration/rehearsal-access-target.sql" 2>"$work_dir/access.err"; then
      if grep -qi 'No space left on device' "$work_dir/access.err"; then printf 'Disposable database storage exhausted.\n' >&2; fi
      printf 'Access rehearsal failed; details suppressed because they may contain private data.\n' >&2
      exit 1
    fi
  fi
  if [ "${SIGAP_REHEARSAL_STRUCTURE:-0}" = 1 ]; then
    if [ "${SIGAP_REHEARSAL_ACCESS:-0}" != 1 ]; then
      printf 'Structure rehearsal requires target, history and access rehearsals.\n' >&2
      exit 2
    fi
    printf 'structure_pass|%s\n' "$pass"
    if ! docker exec -i "$container_id" psql -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -U postgres -d sigap_rehearsal \
        < "$repo_dir/rewrite/migration/rehearsal-structure-target.sql" 2>"$work_dir/structure.err"; then
      if grep -qi 'No space left on device' "$work_dir/structure.err"; then printf 'Disposable database storage exhausted.\n' >&2; fi
      printf 'Structure rehearsal failed; details suppressed because they may contain private data.\n' >&2
      exit 1
    fi
  fi
  if [ "${SIGAP_REHEARSAL_REMAINDER:-0}" = 1 ]; then
    if [ "${SIGAP_REHEARSAL_STRUCTURE:-0}" != 1 ]; then
      printf 'Remaining archive rehearsal requires all preceding rehearsals.\n' >&2
      exit 2
    fi
    printf 'remainder_pass|%s\n' "$pass"
    if ! docker exec -i "$container_id" psql -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -U postgres -d sigap_rehearsal \
        < "$repo_dir/rewrite/migration/rehearsal-remaining-archive.sql" 2>"$work_dir/remainder.err"; then
      if grep -qi 'No space left on device' "$work_dir/remainder.err"; then printf 'Disposable database storage exhausted.\n' >&2; fi
      printf 'Remaining archive rehearsal failed; details suppressed because they may contain private data.\n' >&2
      exit 1
    fi
  fi
  if [ "$pass" = 1 ] && [ "${SIGAP_REHEARSAL_CORRUPT_FIXTURE:-0}" = 1 ]; then
    docker exec "$container_id" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_rehearsal \
      -c "UPDATE rehearsal_target.activity_periods SET name='tampered-fixture'" >/dev/null
  fi
  if [ "$pass" = 1 ] && [ "${SIGAP_REHEARSAL_CORRUPT_HISTORY:-0}" = 1 ]; then
    docker exec "$container_id" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_rehearsal \
      -c "UPDATE rehearsal_target.absence_history SET status='TAMPERED'" >/dev/null
  fi
  if [ "$pass" = 1 ] && [ "${SIGAP_REHEARSAL_CORRUPT_ACCESS:-0}" = 1 ]; then
    docker exec "$container_id" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_rehearsal \
      -c "UPDATE rehearsal_target.access_user_permissions SET allow=NOT allow" >/dev/null
  fi
  if [ "$pass" = 1 ] && [ "${SIGAP_REHEARSAL_CORRUPT_STRUCTURE:-0}" = 1 ]; then
    docker exec "$container_id" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_rehearsal \
      -c "UPDATE rehearsal_target.structure_classes SET teacher_text='tampered-fixture'" >/dev/null
  fi
  if [ "$pass" = 1 ] && [ "${SIGAP_REHEARSAL_CORRUPT_REMAINDER:-0}" = 1 ]; then
    docker exec "$container_id" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_rehearsal \
      -c "UPDATE rehearsal_target.remaining_links SET parent_id=(SELECT id FROM rehearsal_target.remaining_archive WHERE source_table='FormalClass' LIMIT 1)" >/dev/null
  fi
done
