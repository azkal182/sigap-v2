#!/usr/bin/env bash
# Generates structured anomalies.json and a standalone offline anomalies-report.html
# inside gitignored rewrite/.local-backups/ (chmod 700/600, never prints PII to stdout).
# Usage:
#   bash rewrite/migration/export-anomaly-report.sh --test
#   bash rewrite/migration/export-anomaly-report.sh --local
set -euo pipefail
umask 077

root=$(cd "$(dirname "$0")/../.." && pwd -P)
[ "$#" = 1 ] || { printf 'Usage: %s --test|--local\n' "$0" >&2; exit 2; }
mode="$1"
case "$mode" in --test|--local) ;; *) printf 'Usage: %s --test|--local\n' "$0" >&2; exit 2 ;; esac

work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-anomaly-report.XXXXXX")
clone_cid=''
cleanup() {
  [ -n "$clone_cid" ] && docker rm -f "$clone_cid" >/dev/null 2>&1 || true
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

target_cid="$preview"
target_user="sigap_rewrite_dev"
target_db="sigap_rewrite_dev"
source_label="sigap_rewrite_dev (lokal)"

if [ "$mode" = "--test" ]; then
  docker exec "$preview" pg_dump -U sigap_rewrite_dev -d sigap_rewrite_dev -Fc --no-owner --no-privileges > "$work/preview.dump"
  clone_cid=$(docker run -d --rm --network none \
    --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=512m \
    -e POSTGRES_USER=sigap_test -e POSTGRES_DB=sigap_test -e POSTGRES_HOST_AUTH_METHOD=trust \
    postgres:16)
  for _ in $(seq 1 60); do
    docker exec "$clone_cid" pg_isready -h 127.0.0.1 -U sigap_test -d sigap_test >/dev/null 2>&1 && break
    sleep 0.5
  done
  docker exec -i "$clone_cid" pg_restore -U sigap_test -d sigap_test --no-owner --no-privileges < "$work/preview.dump" >"$work/restore.out" 2>"$work/restore.err"
  target_cid="$clone_cid"
  target_user="sigap_test"
  target_db="sigap_test"
  source_label="sigap_test (clone terisolasi)"
fi

docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -tA > "$work/raw.json" <<'EOSQL'
BEGIN READ ONLY;
SELECT jsonb_build_object(
  'colliding_accounts', COALESCE((
    WITH grp AS (
      SELECT
        lower(btrim(u0.username)) AS norm_username,
        count(*) AS group_size,
        bool_or(u0.enabled) AS has_enabled,
        bool_or(EXISTS (
          SELECT 1
          FROM academic_teachers t0
          JOIN academic_schedule_versions s0 ON s0.teacher_id = t0.id AND s0.active
          WHERE t0.user_id = u0.id
        )) AS has_active_schedule
      FROM identity_users u0
      GROUP BY lower(btrim(u0.username))
      HAVING count(*) > 1
    )
    SELECT jsonb_agg(jsonb_build_object(
      'normUsername', g.norm_username,
      'groupSize', g.group_size,
      'userId', u.id,
      'legacyId', u.legacy_id,
      'username', u.username,
      'displayName', u.display_name,
      'roleName', COALESCE(r.name, ''),
      'enabled', u.enabled,
      'teacherActive', t.active,
      'activeSchedulesCount', COALESCE((SELECT count(*) FROM academic_schedule_versions s WHERE s.teacher_id = t.id AND s.active), 0),
      'teacherDormitories', COALESCE((
        SELECT jsonb_agg(d.name || ' (' || d.group_scope || ')' ORDER BY d.name)
        FROM academic_teacher_dormitories td
        JOIN academic_dormitories d ON d.id = td.dormitory_id
        WHERE td.teacher_id = t.id
      ), '[]'::jsonb),
      'legacyScopeReviewHints', COALESCE((
        SELECT jsonb_agg(d.name || ' (' || d.group_scope || ')' ORDER BY d.name)
        FROM access_scope_review rv
        JOIN academic_dormitories d ON d.id = rv.dormitory_id
        WHERE rv.user_id = u.id AND rv.resolved_at IS NULL
      ), '[]'::jsonb)
    ) ORDER BY g.norm_username, u.username)
    FROM identity_users u
    JOIN grp g ON g.norm_username = lower(btrim(u.username))
    LEFT JOIN identity_roles r ON r.id = u.role_id
    LEFT JOIN academic_teachers t ON t.user_id = u.id
    WHERE g.has_enabled OR g.has_active_schedule
  ), '[]'::jsonb),

  'active_teachers_without_dormitories', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'userId', u.id,
      'userLegacyId', u.legacy_id,
      'username', u.username,
      'displayName', u.display_name,
      'teacherId', t.id,
      'teacherLegacyId', t.legacy_id,
      'teacherName', t.name,
      'userEnabled', u.enabled,
      'activeSchedules', (SELECT count(*) FROM academic_schedule_versions s WHERE s.teacher_id = t.id AND s.active),
      'totalSchedules', (SELECT count(*) FROM academic_schedule_versions s WHERE s.teacher_id = t.id),
      'homeroomCount', (SELECT count(*) FROM academic_class_homeroom_assignments h WHERE h.teacher_id = t.id),
      'substitutePairCount', (SELECT count(*) FROM academic_teacher_substitute_pairs p WHERE p.primary_teacher_id = t.id OR p.substitute_teacher_id = t.id),
      'attendanceCount', (
        (SELECT count(*) FROM academic_attendance_teacher_statuses ts WHERE ts.teacher_id = t.id)
        + (SELECT count(*) FROM academic_legacy_teacher_attendance_records lr WHERE lr.teacher_id = t.id)
      )
    ) ORDER BY t.name, u.username)
    FROM academic_teachers t
    JOIN identity_users u ON u.id = t.user_id
    WHERE t.active
      AND NOT EXISTS (SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id = t.id)
      AND (
        u.enabled
        OR EXISTS (SELECT 1 FROM academic_schedule_versions s WHERE s.teacher_id = t.id AND s.active)
      )
  ), '[]'::jsonb),

  'non_pengajar_accounts', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'userId', u.id,
      'legacyId', u.legacy_id,
      'username', u.username,
      'displayName', u.display_name,
      'roleName', COALESCE(r.name, ''),
      'enabled', u.enabled,
      'allDormitories', u.all_dormitories,
      'currentGroups', COALESCE((SELECT jsonb_agg(g.group_scope ORDER BY g.group_scope) FROM access_user_groups g WHERE g.user_id = u.id), '[]'::jsonb),
      'currentDormitories', COALESCE((
        SELECT jsonb_agg(d.name || ' (' || d.group_scope || ')' ORDER BY d.name)
        FROM access_user_dormitories ud
        JOIN academic_dormitories d ON d.id = ud.dormitory_id
        WHERE ud.user_id = u.id
      ), '[]'::jsonb),
      'legacyScopeReviewHints', COALESCE((
        SELECT jsonb_agg(d.name || ' (' || d.group_scope || ')' ORDER BY d.name)
        FROM access_scope_review rv
        JOIN academic_dormitories d ON d.id = rv.dormitory_id
        WHERE rv.user_id = u.id AND rv.resolved_at IS NULL
      ), '[]'::jsonb)
    ) ORDER BY COALESCE(r.name, ''), u.username)
    FROM identity_users u
    LEFT JOIN identity_roles r ON r.id = u.role_id
    WHERE COALESCE(r.name, '') <> 'PENGAJAR'
      AND u.legacy_id IS NOT NULL
      AND (
        NOT u.enabled
        OR (
          NOT u.all_dormitories
          AND (
            NOT EXISTS (SELECT 1 FROM access_user_groups g WHERE g.user_id = u.id)
            OR NOT EXISTS (SELECT 1 FROM access_user_dormitories d WHERE d.user_id = u.id)
          )
        )
      )
  ), '[]'::jsonb),

  'schedule_date_anomalies', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'scheduleId', s.id,
      'legacyId', s.legacy_id,
      'dormitoryName', d.name,
      'groupScope', d.group_scope,
      'className', c.name,
      'subjectName', sub.name,
      'teacherName', t.name,
      'dayOfWeek', s.day_of_week,
      'validFrom', to_char(s.valid_from, 'YYYY-MM-DD HH24:MI:SS'),
      'validTo', CASE WHEN s.valid_to IS NULL THEN NULL ELSE to_char(s.valid_to, 'YYYY-MM-DD HH24:MI:SS') END,
      'timeBasis', s.time_basis,
      'invertedInterval', (s.valid_to IS NOT NULL AND s.valid_to < s.valid_from),
      'alreadyExpired', (s.valid_to IS NOT NULL AND s.valid_to <= now())
    ) ORDER BY d.name, c.name, s.id)
    FROM academic_schedule_versions s
    JOIN academic_classes c ON c.id = s.class_id
    JOIN academic_dormitories d ON d.id = c.dormitory_id
    JOIN academic_subjects sub ON sub.id = s.subject_id
    JOIN academic_teachers t ON t.id = s.teacher_id
    WHERE s.active
      AND (
        (s.valid_to IS NOT NULL AND s.valid_to < s.valid_from)
        OR (s.valid_to IS NOT NULL AND s.valid_to <= now())
      )
  ), '[]'::jsonb),

  'inactive_teacher_active_schedules', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'scheduleId', s.id,
      'legacyId', s.legacy_id,
      'dormitoryName', d.name,
      'groupScope', d.group_scope,
      'className', c.name,
      'subjectName', sub.name,
      'teacherId', t.id,
      'teacherName', t.name,
      'teacherActive', t.active,
      'username', u.username,
      'dayOfWeek', s.day_of_week,
      'validFrom', to_char(s.valid_from, 'YYYY-MM-DD HH24:MI:SS'),
      'validTo', CASE WHEN s.valid_to IS NULL THEN NULL ELSE to_char(s.valid_to, 'YYYY-MM-DD HH24:MI:SS') END
    ) ORDER BY t.name, d.name, c.name, s.id)
    FROM academic_schedule_versions s
    JOIN academic_classes c ON c.id = s.class_id
    JOIN academic_dormitories d ON d.id = c.dormitory_id
    JOIN academic_subjects sub ON sub.id = s.subject_id
    JOIN academic_teachers t ON t.id = s.teacher_id
    LEFT JOIN identity_users u ON u.id = t.user_id
    WHERE s.active AND NOT t.active
  ), '[]'::jsonb),

  'student_dormitory_anomalies', COALESCE((
    WITH flags AS (
      SELECT
        st.id,
        ARRAY_REMOVE(ARRAY[
          CASE WHEN st.status = 'ACTIVE' AND st.dormitory_id IS NULL THEN 'ACTIVE_NO_OR_MISMATCH_DORM' END,
          CASE WHEN EXISTS (
            SELECT 1 FROM academic_student_dormitory_history h
            JOIN academic_dormitories hd ON hd.id = h.dormitory_id
            WHERE h.student_id = st.id AND hd.group_scope <> st.group_scope
          ) THEN 'HISTORY_GROUP_MISMATCH' END,
          CASE WHEN st.status <> 'ACTIVE' AND (st.dormitory_id IS NOT NULL OR st.class_id IS NOT NULL) THEN 'INACTIVE_STILL_IN_DORM_OR_CLASS' END,
          CASE WHEN st.external_member_id IS NULL OR btrim(st.external_member_id) = '' THEN 'MISSING_EXTERNAL_MEMBER_ID' END
        ], NULL) AS anomaly_types
      FROM academic_students st
    )
    SELECT jsonb_agg(jsonb_build_object(
      'studentId', st.id,
      'legacyId', st.legacy_id,
      'nis', st.nis,
      'externalMemberId', COALESCE(st.external_member_id, ''),
      'studentName', st.name,
      'status', st.status,
      'groupScope', st.group_scope,
      'dormitoryName', COALESCE(d.name, ''),
      'className', COALESCE(c.name, ''),
      'anomalyTypes', f.anomaly_types,
      'historySummary', COALESCE((
        SELECT jsonb_agg(hd.name || ' (' || hd.group_scope || ', ' || h.status || ')' ORDER BY h.start_at DESC NULLS LAST)
        FROM academic_student_dormitory_history h
        JOIN academic_dormitories hd ON hd.id = h.dormitory_id
        WHERE h.student_id = st.id
      ), '[]'::jsonb),
      'migrationExceptionReasons', COALESCE((
        SELECT jsonb_agg(ex.reason ORDER BY ex.reason)
        FROM local_migration_exceptions ex
        WHERE ex.entity_type = 'student' AND ex.legacy_id = st.legacy_id
      ), '[]'::jsonb)
    ) ORDER BY (st.status = 'ACTIVE') DESC, array_to_string(f.anomaly_types, ','), st.name, st.id)
    FROM academic_students st
    JOIN flags f ON f.id = st.id
    LEFT JOIN academic_dormitories d ON d.id = st.dormitory_id
    LEFT JOIN academic_classes c ON c.id = st.class_id
    WHERE cardinality(f.anomaly_types) > 0
  ), '[]'::jsonb),

  'sks_inverted_intervals', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'sksVersionId', sv.id,
      'legacyId', sv.legacy_id,
      'trackName', COALESCE(tr.name, ''),
      'sksName', sv.name,
      'sksKey', COALESCE(sv.sks_key, ''),
      'passingGrade', sv.passing_grade,
      'validFrom', to_char(sv.valid_from, 'YYYY-MM-DD HH24:MI:SS'),
      'validTo', CASE WHEN sv.valid_to IS NULL THEN NULL ELSE to_char(sv.valid_to, 'YYYY-MM-DD HH24:MI:SS') END,
      'deletedAt', CASE WHEN sv.deleted_at IS NULL THEN NULL ELSE to_char(sv.deleted_at, 'YYYY-MM-DD HH24:MI:SS') END
    ) ORDER BY COALESCE(tr.name, ''), sv.valid_from, sv.id)
    FROM academic_sks_versions sv
    LEFT JOIN academic_tracks tr ON tr.id = sv.track_id
    WHERE sv.deleted_at IS NULL AND sv.valid_to IS NOT NULL AND sv.valid_to < sv.valid_from
  ), '[]'::jsonb),

  'context_summary', jsonb_build_object(
    'totalUsers', (SELECT count(*) FROM identity_users),
    'enabledUsers', (SELECT count(*) FROM identity_users WHERE enabled),
    'totalStudents', (SELECT count(*) FROM academic_students),
    'activeStudents', (SELECT count(*) FROM academic_students WHERE status = 'ACTIVE'),
    'activeSchedules', (SELECT count(*) FROM academic_schedule_versions WHERE active),
    'pengajarAutoOnboardReady', (
      WITH norm AS (
        SELECT id, count(*) OVER (PARTITION BY lower(btrim(username))) AS cnt
        FROM identity_users
      ),
      td AS (
        SELECT t.user_id, count(DISTINCT d.group_scope) AS grp_cnt, count(td.dormitory_id) AS dorm_cnt
        FROM academic_teachers t
        JOIN academic_teacher_dormitories td ON td.teacher_id = t.id
        JOIN academic_dormitories d ON d.id = td.dormitory_id
        WHERE t.active
        GROUP BY t.user_id
      )
      SELECT count(*)
      FROM identity_users u
      JOIN identity_roles r ON r.id = u.role_id
      JOIN norm n ON n.id = u.id
      JOIN td ON td.user_id = u.id
      WHERE r.name = 'PENGAJAR' AND n.cnt = 1 AND td.grp_cnt = 1 AND td.dorm_cnt >= 1
    ),
    'activeClassesWithoutHomeroom', (
      SELECT count(*) FROM academic_classes c
      WHERE c.active AND NOT EXISTS (
        SELECT 1 FROM academic_class_homeroom_assignments h WHERE h.class_id = c.id AND h.valid_to IS NULL
      )
    ),
    'activeSubstitutePairs', (SELECT count(*) FROM academic_teacher_substitute_pairs WHERE valid_to IS NULL),
    'legacyTeacherAbsentRows', (SELECT count(*) FROM academic_legacy_teacher_attendance_records WHERE source_status = 'ABSENT'),
    'legacyExamAttemptGt1', (SELECT count(*) FROM academic_exam_results WHERE attempt_number > 1)
  )
);
COMMIT;
EOSQL

if [ "$mode" = "--test" ]; then
  out_dir="$work/report-test"
else
  out_dir="$root/rewrite/.local-backups/anomaly-report.$(date +%Y%m%d-%H%M%S)"
fi
mkdir -p -m 700 "$out_dir"

python3 - "$work/raw.json" "$out_dir" "$source_label" <<'PY'
import datetime
import json
import os
import sys

raw_path, out_dir, source_label = sys.argv[1], sys.argv[2], sys.argv[3]
with open(raw_path, "r", encoding="utf-8") as f:
    raw = json.load(f)

generated_at = datetime.datetime.now().astimezone().isoformat(timespec="seconds")

categories = [
    {
        "id": "colliding_accounts",
        "priority": "P1",
        "title": "Username Bentrok (Setelah Trim & Casefold)",
        "anomalyDescription": (
            "Ditemukan akun dengan username yang menjadi sama jika huruf besar/kecil disamakan dan spasi di ujung dibuang. "
            "Di legacy keduanya bisa tercatat sebagai baris berbeda karena sensitivitas huruf/spasi."
        ),
        "impactDescription": (
            "Jika kedua akun diaktifkan sembarangan, pengajar atau operator berisiko gagal login atau masuk ke akun duplikat yang salah."
        ),
        "decisionRequired": (
            "Untuk setiap grup normUsername yang sama, putuskan 1 akun yang benar-benar dipakai (Aktifkan) dan tandai duplikatnya sebagai Nonaktif, "
            "atau rapikan langsung username/statusnya di database legacy sebelum cutover."
        ),
        "decisionOptions": ["Aktifkan Akun Ini", "Biarkan Nonaktif (Duplikat)", "Ubah Username di Legacy"],
        "columns": [
            {"key": "normUsername", "label": "Grup Username"},
            {"key": "username", "label": "Username Asli"},
            {"key": "displayName", "label": "Nama Tampilan"},
            {"key": "roleName", "label": "Role"},
            {"key": "teacherActive", "label": "Guru Aktif"},
            {"key": "activeSchedulesCount", "label": "Jadwal Aktif"},
            {"key": "teacherDormitories", "label": "Asrama Mengajar"},
            {"key": "legacyScopeReviewHints", "label": "Jejak Asrama User"},
        ],
        "items": raw["colliding_accounts"],
    },
    {
        "id": "active_teachers_without_dormitories",
        "priority": "P1",
        "title": "Pengajar Aktif Tanpa Penugasan Asrama",
        "anomalyDescription": (
            "Data pengajar berstatus active = true pada academic_teachers, tetapi tidak memiliki satupun baris di academic_teacher_dormitories. "
            "Hasil cek silang menunjukkan 0 jadwal, 0 wali kelas, 0 pasangan pengganti, dan 0 riwayat absensi."
        ),
        "impactDescription": (
            "Karena tidak memiliki asrama, sistem tidak dapat menentukan kelompok (PUTRA/PUTRI) maupun asrama akun secara otomatis."
        ),
        "decisionRequired": (
            "Konfirmasikan apakah ke-46 pengajar ini memang sudah tidak mengajar (aman dibiarkan nonaktif saat impor), "
            "atau ada sebagian kecil yang perlu ditugaskan asramanya sebagai pengajar utama/pengganti."
        ),
        "decisionOptions": ["Biarkan Nonaktif (Tidak Mengajar)", "Tugaskan Asrama & Aktifkan"],
        "columns": [
            {"key": "teacherName", "label": "Nama Pengajar"},
            {"key": "username", "label": "Username"},
            {"key": "displayName", "label": "Nama Akun"},
            {"key": "activeSchedules", "label": "Jadwal Aktif"},
            {"key": "totalSchedules", "label": "Total Jadwal"},
            {"key": "homeroomCount", "label": "Wali Kelas"},
            {"key": "substitutePairCount", "label": "Pengganti"},
            {"key": "attendanceCount", "label": "Riwayat Absen"},
        ],
        "items": raw["active_teachers_without_dormitories"],
    },
    {
        "id": "non_pengajar_accounts",
        "priority": "P1",
        "title": "Akun Staf & Admin Non-Pengajar (Scope PUTRA/PUTRI Belum Ditetapkan)",
        "anomalyDescription": (
            "Akun non-PENGAJAR (ADMIN, OPERATOR_DORM, ACADEMIC, TIMDIS_DORM, OPERATOR_PUSAT, KEPDAR, KEAMANAN, KESEHATAN) "
            "belum memiliki cakupan kelompok PUTRA/PUTRI aktif. Sebanyak 68 akun memiliki jejak asrama lama di access_scope_review, "
            "sedangkan KEAMANAN dan KESEHATAN tidak memiliki jejak asrama lama."
        ),
        "impactDescription": (
            "Akun yang tidak diberi groupScopes dan asrama tidak akan bisa melihat data santri, jadwal, keamanan, UKS, maupun laporan."
        ),
        "decisionRequired": (
            "Tentukan akun staf mana yang masih bertugas (Aktifkan vs Biarkan Nonaktif), tetapkan kelompok PUTRA/PUTRI atau Semua Asrama (khusus Admin Penuh), "
            "serta pastikan cakupan untuk KEAMANAN dan KESEHATAN."
        ),
        "decisionOptions": ["Aktifkan + Ikuti Jejak Asrama Lama", "Aktifkan + Semua Asrama (Admin Penuh)", "Tetapkan Manual (Putra/Putri)", "Biarkan Nonaktif"],
        "columns": [
            {"key": "roleName", "label": "Role"},
            {"key": "username", "label": "Username"},
            {"key": "displayName", "label": "Nama"},
            {"key": "enabled", "label": "Status Login"},
            {"key": "currentGroups", "label": "Kelompok Saat Ini"},
            {"key": "currentDormitories", "label": "Asrama Aktif Saat Ini"},
            {"key": "legacyScopeReviewHints", "label": "Jejak Asrama Lama"},
        ],
        "items": raw["non_pengajar_accounts"],
    },
    {
        "id": "schedule_date_anomalies",
        "priority": "P1",
        "title": "Jadwal Aktif Berinterval Tanggal Terbalik / Kedaluwarsa",
        "anomalyDescription": (
            "Jadwal pelajaran berstatus active = true namun tanggal valid_to lebih awal dari valid_from dan sudah melewati tanggal hari ini."
        ),
        "impactDescription": (
            "Tidak tampil pada absensi hari ini karena tidak berlaku secara tanggal, tetapi tetap muncul di daftar jadwal aktif dan halaman rekonsiliasi jadwal."
        ),
        "decisionRequired": (
            "Putuskan apakah jadwal ini ditutup statusnya menjadi nonaktif (active = false) tanpa menghapus riwayat absensi, atau tanggalnya perlu diperbaiki."
        ),
        "decisionOptions": ["Tutup Jadwal (Set Nonaktif)", "Perbaiki Tanggal Berlaku"],
        "columns": [
            {"key": "dormitoryName", "label": "Asrama"},
            {"key": "groupScope", "label": "Kelompok"},
            {"key": "className", "label": "Kelas"},
            {"key": "subjectName", "label": "Pelajaran"},
            {"key": "teacherName", "label": "Pengajar"},
            {"key": "dayOfWeek", "label": "Hari (0-6)"},
            {"key": "validFrom", "label": "Valid From"},
            {"key": "validTo", "label": "Valid To"},
        ],
        "items": raw["schedule_date_anomalies"],
    },
    {
        "id": "inactive_teacher_active_schedules",
        "priority": "P1",
        "title": "Jadwal Aktif Milik Pengajar Berstatus Nonaktif",
        "anomalyDescription": (
            "Terdapat jadwal pelajaran berstatus active = true sementara data pengajarnya di academic_teachers berstatus active = false."
        ),
        "impactDescription": (
            "Sistem absensi (/attendance dan dashboard) mensyaratkan pengajar utama aktif, sehingga jadwal ini tidak bisa diisi absensinya."
        ),
        "decisionRequired": (
            "Putuskan apakah jadwal ini memang sudah berhenti (tutup active = false), harus dipindahkan ke pengajar aktif lain, atau pengajarnya seharusnya diaktifkan."
        ),
        "decisionOptions": ["Tutup Jadwal (Set Nonaktif)", "Ganti Pengajar Aktif", "Aktifkan Pengajar"],
        "columns": [
            {"key": "dormitoryName", "label": "Asrama"},
            {"key": "groupScope", "label": "Kelompok"},
            {"key": "className", "label": "Kelas"},
            {"key": "subjectName", "label": "Pelajaran"},
            {"key": "teacherName", "label": "Nama Pengajar"},
            {"key": "username", "label": "Username"},
            {"key": "teacherActive", "label": "Guru Aktif"},
            {"key": "dayOfWeek", "label": "Hari (0-6)"},
        ],
        "items": raw["inactive_teacher_active_schedules"],
    },
    {
        "id": "student_dormitory_anomalies",
        "priority": "P2",
        "title": "Anomali Data Santri (Mismatch Asrama/Riwayat, Inaktif di Asrama, Tanpa ID Anggota)",
        "anomalyDescription": (
            "Dari 1.959 santri terimpor (seluruhnya memiliki asrama atau riwayat asrama; 264 santri tanpa keduanya sudah dilewati otomatis), "
            "daftar ini hanya memuat santri yang benar-benar bermasalah: santri ACTIVE tanpa asrama sah karena bentrok PUTRA/PUTRI (1), "
            "santri ACTIVE dengan riwayat asrama masa lalu lintas PUTRA/PUTRI (1), santri INACTIVE yang masih menempel di asrama/kelas aktif (3), "
            "serta santri tanpa external_member_id / id_anggota (9). "
            "(299 santri keluar/lulus lainnya memiliki riwayat asrama valid 100% tanpa ambigu)."
        ),
        "impactDescription": (
            "Santri ACTIVE tanpa asrama sah tidak muncul di absensi petugas; santri INACTIVE yang masih menempel di asrama/kelas ikut terbaca aktif di beberapa daftar; "
            "dan santri tanpa external_member_id tidak bisa dicocokkan ke sistem keanggotaan eksternal."
        ),
        "decisionRequired": (
            "Bersihkan baris-baris ini di legacy sebelum cutover (betulkan gender/asrama santri ACTIVE yang bentrok, lepaskan asrama/kelas santri INACTIVE, "
            "dan lengkapi id_anggota bila ada)."
        ),
        "decisionOptions": ["Perbaiki di Legacy Sebelum Cutover", "Kosongkan Asrama/Kelas (Santri Inaktif)", "Biarkan sebagai Arsip Historis"],
        "columns": [
            {"key": "nis", "label": "NIS"},
            {"key": "studentName", "label": "Nama Santri"},
            {"key": "status", "label": "Status"},
            {"key": "groupScope", "label": "Gender"},
            {"key": "dormitoryName", "label": "Asrama Aktif"},
            {"key": "className", "label": "Kelas Aktif"},
            {"key": "anomalyTypes", "label": "Jenis Anomali"},
            {"key": "historySummary", "label": "Riwayat Asrama"},
            {"key": "externalMemberId", "label": "ID Anggota"},
        ],
        "items": raw["student_dormitory_anomalies"],
    },
    {
        "id": "sks_inverted_intervals",
        "priority": "P2",
        "title": "Aturan SKS dengan Interval Tanggal Terbalik",
        "anomalyDescription": (
            "Versi aturan SKS pada academic_sks_versions yang memiliki tanggal valid_to lebih kecil dari valid_from (dipertahankan apa adanya dari legacy)."
        ),
        "impactDescription": (
            "Perlu dipastikan apakah ada aturan SKS yang masih dipakai untuk ujian aktif yang tanggalnya salah, atau seluruhnya murni data histori lama."
        ),
        "decisionRequired": (
            "Periksa kolom deletedAt dan trackName: jika sudah dihapus/historis biarkan saja sebagai arsip; jika masih dipakai aktif perbaiki rentang tanggalnya."
        ),
        "decisionOptions": ["Biarkan Arsip Historis", "Perbaiki Tanggal SKS"],
        "columns": [
            {"key": "trackName", "label": "Fan / Track"},
            {"key": "sksName", "label": "Nama SKS"},
            {"key": "sksKey", "label": "Kode SKS"},
            {"key": "passingGrade", "label": "KKM"},
            {"key": "validFrom", "label": "Valid From"},
            {"key": "validTo", "label": "Valid To"},
            {"key": "deletedAt", "label": "Deleted At (Legacy)"},
        ],
        "items": raw["sks_inverted_intervals"],
    },
]

payload = {
    "generatedAt": generated_at,
    "source": source_label,
    "contextSummary": raw["context_summary"],
    "categories": [
        {**cat, "count": len(cat["items"])}
        for cat in categories
    ],
}

json_path = os.path.join(out_dir, "anomalies.json")
with open(json_path, "w", encoding="utf-8") as f:
    json.dump(payload, f, ensure_ascii=False, indent=2)

safe_json_for_script = json.dumps(payload, ensure_ascii=False).replace("</", "<\\/")

html_template = """<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>SIGAP — Laporan Data Anomali Pra-Cutover</title>
  <style>
    :root {
      --bg: #f6f7f9;
      --surface: #ffffff;
      --surface-2: #f1f5f9;
      --border: #e2e8f0;
      --text: #0f172a;
      --muted: #475569;
      --primary: #0f766e;
      --primary-soft: #ccfbf1;
      --p1-bg: #fef2f2;
      --p1-border: #fecaca;
      --p1-text: #b91c1c;
      --p2-bg: #eff6ff;
      --p2-border: #bfdbfe;
      --p2-text: #1d4ed8;
      --warn-bg: #fffbeb;
      --warn-border: #fde68a;
      --warn-text: #92400e;
      --ok-bg: #ecfdf5;
      --ok-text: #065f46;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    .container { max-width: 1440px; margin: 0 auto; padding: 24px; }
    header {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 20px 24px;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      margin-bottom: 20px;
    }
    header h1 { margin: 0 0 4px; font-size: 22px; }
    header p { margin: 0; font-size: 13px; color: var(--muted); }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    .btn {
      appearance: none;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      padding: 8px 14px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn:hover { background: var(--surface-2); }
    .btn-primary {
      background: var(--primary);
      border-color: var(--primary);
      color: #fff;
    }
    .btn-primary:hover { opacity: 0.92; background: var(--primary); }
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 12px;
      margin-bottom: 20px;
    }
    .stat-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 14px 16px;
    }
    .stat-card .label { font-size: 12px; color: var(--muted); }
    .stat-card .val { font-size: 24px; font-weight: 700; margin-top: 2px; }
    .stat-card .sub { font-size: 12px; color: var(--muted); margin-top: 2px; }
    .layout { display: grid; grid-template-columns: 320px minmax(0, 1fr); gap: 20px; align-items: start; }
    @media (max-width: 960px) { .layout { grid-template-columns: 1fr; } }
    .sidebar {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 12px;
      position: sticky;
      top: 16px;
    }
    .sidebar h2 { font-size: 12px; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); margin: 4px 8px 10px; }
    .cat-btn {
      width: 100%;
      text-align: left;
      background: transparent;
      border: 1px solid transparent;
      border-radius: 10px;
      padding: 10px 12px;
      margin-bottom: 6px;
      cursor: pointer;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 8px;
      color: var(--text);
    }
    .cat-btn:hover { background: var(--surface-2); }
    .cat-btn.active { background: var(--primary-soft); border-color: #99f6e4; }
    .cat-title { font-size: 13px; font-weight: 600; display: block; }
    .cat-meta { font-size: 11px; color: var(--muted); margin-top: 2px; display: block; }
    .badge {
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      white-space: nowrap;
    }
    .badge-p1 { background: var(--p1-bg); color: var(--p1-text); border: 1px solid var(--p1-border); }
    .badge-p2 { background: var(--p2-bg); color: var(--p2-text); border: 1px solid var(--p2-border); }
    .badge-ok { background: var(--ok-bg); color: var(--ok-text); }
    .badge-warn { background: var(--warn-bg); color: var(--warn-text); border: 1px solid var(--warn-border); }
    .badge-neutral { background: var(--surface-2); color: var(--muted); border: 1px solid var(--border); }
    .main {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 20px;
      min-width: 0;
    }
    .info-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 12px;
      margin: 14px 0 18px;
    }
    .info-box {
      border-radius: 10px;
      padding: 12px 14px;
      font-size: 13px;
      border: 1px solid var(--border);
      background: var(--surface-2);
    }
    .info-box.decision {
      background: var(--warn-bg);
      border-color: var(--warn-border);
      color: var(--warn-text);
    }
    .info-box h3 { margin: 0 0 4px; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 12px;
    }
    .search-input {
      width: min(380px, 100%);
      padding: 8px 12px;
      border: 1px solid var(--border);
      border-radius: 8px;
      font-size: 13px;
    }
    .table-wrap {
      overflow-x: auto;
      border: 1px solid var(--border);
      border-radius: 10px;
    }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td {
      padding: 9px 11px;
      text-align: left;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }
    th { background: var(--surface-2); font-weight: 600; color: var(--muted); white-space: nowrap; }
    tr:hover td { background: #f8fafc; }
    select.dec-select, input.note-input {
      font-size: 12px;
      padding: 5px 8px;
      border: 1px solid var(--border);
      border-radius: 6px;
      background: #fff;
      width: 100%;
      min-width: 170px;
    }
    .pill-list { display: flex; flex-wrap: wrap; gap: 4px; }
    .pill {
      display: inline-block;
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 1px 6px;
      font-size: 11px;
    }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div>
        <h1>Laporan Data Anomali Pra-Cutover SIGAP</h1>
        <p id="header-meta"></p>
      </div>
      <div class="actions">
        <button class="btn" id="btn-reset-decisions" type="button">Reset Catatan Keputusan</button>
        <button class="btn btn-primary" id="btn-export-decisions" type="button">Unduh Keputusan (.json)</button>
      </div>
    </header>

    <div class="stats" id="stats-cards"></div>

    <div class="layout">
      <aside class="sidebar">
        <h2>Kategori Anomali</h2>
        <div id="category-list"></div>
      </aside>
      <main class="main" id="main-panel"></main>
    </div>
  </div>

  <script id="anomaly-data" type="application/json">__ANOMALY_JSON__</script>
  <script>
    const payload = JSON.parse(document.getElementById('anomaly-data').textContent);
    const STORAGE_KEY = 'sigap-precutover-anomaly-decisions-v1';
    let savedDecisions = {};
    try {
      savedDecisions = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {};
    } catch {
      savedDecisions = {};
    }

    let activeCatId = (payload.categories.find(c => c.count > 0) || payload.categories[0]).id;
    let searchQuery = '';
    let filterUndecidedOnly = false;

    function esc(v) {
      return String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function rowKey(catId, item, idx) {
      const id = item.userId || item.scheduleId || item.studentId || item.sksVersionId || idx;
      return catId + ':' + id;
    }

    function saveStore() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(savedDecisions));
      } catch {}
    }

    function renderStats() {
      const p1Total = payload.categories.filter(c => c.priority === 'P1').reduce((s, c) => s + c.count, 0);
      const p2Total = payload.categories.filter(c => c.priority === 'P2').reduce((s, c) => s + c.count, 0);
      const decidedCount = Object.values(savedDecisions).filter(d => d && d.decision).length;
      const ctx = payload.contextSummary || {};

      document.getElementById('header-meta').textContent =
        'Sumber: ' + payload.source + ' · Dibuat: ' + payload.generatedAt + ' · File lokal privat (jangan di-commit)';

      document.getElementById('stats-cards').innerHTML = `
        <div class="stat-card">
          <div class="label">Anomali P1 (Akun, Pengajar, Jadwal)</div>
          <div class="val">${p1Total}</div>
          <div class="sub">Langsung memengaruhi login &amp; jadwal operasional</div>
        </div>
        <div class="stat-card">
          <div class="label">Anomali P2 (Santri &amp; SKS)</div>
          <div class="val">${p2Total}</div>
          <div class="sub">Perlu cek santri aktif tanpa asrama &amp; arsip</div>
        </div>
        <div class="stat-card">
          <div class="label">Akun Aktif &amp; Santri Terimpor</div>
          <div class="val">${ctx.enabledUsers ?? 0} akun · ${ctx.totalStudents ?? 0} santri</div>
          <div class="sub">${ctx.activeStudents ?? 0} santri aktif · ${ctx.activeSchedules ?? 0} jadwal aktif</div>
        </div>
        <div class="stat-card">
          <div class="label">Keputusan Dicatat (Browser Ini)</div>
          <div class="val" id="decided-val">${decidedCount}</div>
          <div class="sub">Tersimpan otomatis di localStorage</div>
        </div>
      `;
    }

    function renderSidebar() {
      const list = document.getElementById('category-list');
      list.innerHTML = payload.categories.map(cat => {
        const badgeCls = cat.priority === 'P1' ? 'badge-p1' : 'badge-p2';
        return `
          <button type="button" class="cat-btn ${cat.id === activeCatId ? 'active' : ''}" data-cat="${esc(cat.id)}">
            <span>
              <span class="cat-title">${esc(cat.title)}</span>
              <span class="cat-meta">${cat.count} data</span>
            </span>
            <span class="badge ${badgeCls}">${esc(cat.priority)} · ${cat.count}</span>
          </button>
        `;
      }).join('');
      list.querySelectorAll('.cat-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          activeCatId = btn.dataset.cat;
          searchQuery = '';
          filterUndecidedOnly = false;
          renderAll();
        });
      });
    }

    function formatCell(val, key) {
      if (val === null || val === undefined || val === '') {
        return '<span class="muted">-</span>';
      }
      if (Array.isArray(val)) {
        if (val.length === 0) return '<span class="muted">Kosong</span>';
        return '<div class="pill-list">' + val.map(x => `<span class="pill">${esc(x)}</span>`).join('') + '</div>';
      }
      if (typeof val === 'boolean') {
        if (key === 'enabled' || key === 'teacherActive') {
          return val
            ? '<span class="badge badge-ok">Ya / Aktif</span>'
            : '<span class="badge badge-neutral">Tidak / Nonaktif</span>';
        }
        return val ? 'Ya' : 'Tidak';
      }
      if (key === 'status') {
        return val === 'ACTIVE'
          ? '<span class="badge badge-p1">ACTIVE (Wajib Cek)</span>'
          : `<span class="badge badge-neutral">${esc(val)}</span>`;
      }
      if (key === 'normUsername' || key === 'username' || key === 'nis') {
        return `<span class="mono">${esc(val)}</span>`;
      }
      return esc(val);
    }

    function renderMain() {
      const cat = payload.categories.find(c => c.id === activeCatId);
      if (!cat) return;

      const q = searchQuery.trim().toLowerCase();
      const filtered = cat.items
        .map((item, idx) => ({ item, idx, rkey: rowKey(cat.id, item, idx) }))
        .filter(({ item, rkey }) => {
          if (filterUndecidedOnly && savedDecisions[rkey]?.decision) return false;
          if (!q) return true;
          return JSON.stringify(item).toLowerCase().includes(q);
        });

      const badgeCls = cat.priority === 'P1' ? 'badge-p1' : 'badge-p2';

      document.getElementById('main-panel').innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
          <div>
            <span class="badge ${badgeCls}">${esc(cat.priority)} · ${cat.count} Data</span>
            <h2 style="margin:6px 0 0;font-size:20px">${esc(cat.title)}</h2>
          </div>
        </div>

        <div class="info-grid">
          <div class="info-box">
            <h3>Apa Anomalinya?</h3>
            <div>${esc(cat.anomalyDescription)}</div>
          </div>
          <div class="info-box">
            <h3>Dampak Operasional</h3>
            <div>${esc(cat.impactDescription)}</div>
          </div>
          <div class="info-box decision">
            <h3>Apa yang Harus Anda Putuskan?</h3>
            <div>${esc(cat.decisionRequired)}</div>
          </div>
        </div>

        <div class="toolbar">
          <input id="search-box" class="search-input" type="search" value="${esc(searchQuery)}" placeholder="Cari nama, username, asrama, NIS, role..." />
          <div style="display:flex;gap:12px;align-items:center;font-size:13px">
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer">
              <input id="chk-undecided" type="checkbox" ${filterUndecidedOnly ? 'checked' : ''} />
              Hanya yang belum diputuskan
            </label>
            <span style="color:var(--muted)">Menampilkan ${filtered.length} dari ${cat.count} baris</span>
          </div>
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                ${cat.columns.map(col => `<th>${esc(col.label)}</th>`).join('')}
                <th>Keputusan Anda</th>
                <th>Catatan</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.length === 0 ? `
                <tr><td colspan="${cat.columns.length + 3}" style="text-align:center;color:var(--muted);padding:24px">Tidak ada baris yang cocok dengan filter.</td></tr>
              ` : filtered.map(({ item, idx, rkey }) => {
                const cur = savedDecisions[rkey] || { decision: '', note: '' };
                return `
                  <tr>
                    <td class="mono">${idx + 1}</td>
                    ${cat.columns.map(col => `<td>${formatCell(item[col.key], col.key)}</td>`).join('')}
                    <td>
                      <select class="dec-select" data-rkey="${esc(rkey)}">
                        <option value="">— Belum diputuskan —</option>
                        ${cat.decisionOptions.map(opt => `<option value="${esc(opt)}" ${cur.decision === opt ? 'selected' : ''}>${esc(opt)}</option>`).join('')}
                      </select>
                    </td>
                    <td>
                      <input class="note-input" type="text" data-rkey="${esc(rkey)}" value="${esc(cur.note || '')}" placeholder="Catatan opsional..." />
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;

      const searchEl = document.getElementById('search-box');
      searchEl.addEventListener('input', (e) => {
        searchQuery = e.target.value;
        const pos = e.target.selectionStart;
        renderMain();
        const nextEl = document.getElementById('search-box');
        nextEl.focus();
        nextEl.setSelectionRange(pos, pos);
      });

      document.getElementById('chk-undecided').addEventListener('change', (e) => {
        filterUndecidedOnly = e.target.checked;
        renderMain();
      });

      document.querySelectorAll('.dec-select').forEach(sel => {
        sel.addEventListener('change', (e) => {
          const k = e.target.dataset.rkey;
          savedDecisions[k] = { ...(savedDecisions[k] || {}), decision: e.target.value };
          saveStore();
          const valEl = document.getElementById('decided-val');
          if (valEl) valEl.textContent = Object.values(savedDecisions).filter(d => d && d.decision).length;
        });
      });

      document.querySelectorAll('.note-input').forEach(inp => {
        inp.addEventListener('input', (e) => {
          const k = e.target.dataset.rkey;
          savedDecisions[k] = { ...(savedDecisions[k] || {}), note: e.target.value };
          saveStore();
        });
      });
    }

    function renderAll() {
      renderStats();
      renderSidebar();
      renderMain();
    }

    document.getElementById('btn-export-decisions').addEventListener('click', () => {
      const exportObj = {
        exportedAt: new Date().toISOString(),
        source: payload.source,
        decisions: [],
      };
      for (const cat of payload.categories) {
        cat.items.forEach((item, idx) => {
          const k = rowKey(cat.id, item, idx);
          const d = savedDecisions[k];
          if (d && (d.decision || d.note)) {
            exportObj.decisions.push({
              category: cat.id,
              decision: d.decision || '',
              note: d.note || '',
              identifier: item.userId || item.scheduleId || item.studentId || item.sksVersionId || null,
              legacyId: item.legacyId || item.userLegacyId || null,
              username: item.username || null,
              label: item.displayName || item.teacherName || item.studentName || item.sksName || item.className || null,
            });
          }
        });
      }
      const blob = new Blob([JSON.stringify(exportObj, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'sigap-anomaly-decisions.json';
      a.click();
      URL.revokeObjectURL(a.href);
    });

    document.getElementById('btn-reset-decisions').addEventListener('click', () => {
      if (!confirm('Hapus seluruh catatan keputusan yang tersimpan di browser ini?')) return;
      savedDecisions = {};
      saveStore();
      renderAll();
    });

    renderAll();
  </script>
</body>
</html>
"""

html_path = os.path.join(out_dir, "anomalies-report.html")
with open(html_path, "w", encoding="utf-8") as f:
    f.write(html_template.replace("__ANOMALY_JSON__", safe_json_for_script))

os.chmod(json_path, 0o600)
os.chmod(html_path, 0o600)

summary = {c["id"]: c["count"] for c in payload["categories"]}
print("Summary (non-PII):", json.dumps(summary))
PY

chmod 700 "$out_dir"
if [ "$mode" = "--test" ]; then
  python3 - "$out_dir/anomalies.json" "$out_dir/anomalies-report.html" <<'PY'
import json, sys
data = json.load(open(sys.argv[1], "r", encoding="utf-8"))
assert len(data["categories"]) == 7, "Expected 7 anomaly categories"
for cat in data["categories"]:
    assert cat["anomalyDescription"] and cat["decisionRequired"], f"Missing metadata on {cat['id']}"
html = open(sys.argv[2], "r", encoding="utf-8").read()
assert "__ANOMALY_JSON__" not in html and 'id="anomaly-data"' in html
print("Verified --test JSON & HTML structure (7 categories).")
PY
else
  printf 'Local anomaly JSON & HTML report generated (gitignored, chmod 700/600):\n'
  printf '  JSON : %s/anomalies.json\n' "$out_dir"
  printf '  HTML : %s/anomalies-report.html\n' "$out_dir"
fi
