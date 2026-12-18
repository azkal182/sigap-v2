\set ON_ERROR_STOP on
-- Idempotent one-shot pre-cutover reconciliation & activation script.
-- Expects session config 'sigap.manifest_b64' (or psql variable :manifest_b64).
-- Supports both explicit manifest accounts and declarative --preset final-putra-cutover rules.
-- Outputs ONLY non-PII aggregate counts.

BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1', 0));
SELECT set_config('sigap.manifest_b64', :'manifest_b64', true);

DO $$
DECLARE
  v_manifest jsonb;
  v_auto_onboard boolean;
  v_apply_final_rules boolean;
  v_elem jsonb;
  v_match_by text;
  v_identifier text;
  v_enable boolean;
  v_role_name text;
  v_role_id uuid;
  v_all_dormitories boolean;
  v_groups text[];
  v_dorm_names text[];
  v_dorm_ids_raw text[];
  v_resolved_dorms uuid[];
  v_user_id uuid;
  v_match_count int;
  v_seen_users uuid[] := ARRAY[]::uuid[];
  v_manifest_changed int := 0;
  v_teacher_onboarded int := 0;
  v_final_users_updated int := 0;
  v_teacher_rec record;
  v_staff_rec record;
  v_collision_rec record;
  v_state_diff boolean;
  v_cur_enabled boolean;
  v_cur_role_id uuid;
  v_cur_all_dormitories boolean;
  v_cur_groups text[];
  v_cur_dorms uuid[];
  v_putra_dorm_ids uuid[];
  v_putri_student_ids uuid[];
  v_putri_legacy_ids text[];
  v_deleted_putri_students int := 0;
  v_deleted_mismatch_hist int := 0;
  v_graduated_inactive int := 0;
  v_closed_schedules int := 0;
  v_archived_inverted_sks int := 0;
  v_matched_homerooms int := 0;
  v_req_perm_missing int;
  v_missing_scope_count int;
  v_bad_dorm_scope_count int;
  v_colliding_enabled_count int;
  v_hidden_teacher_schedules int;
  v_remaining_putri_students int;
  v_active_students_no_dorm int;
  v_non_active_in_dorm int;
  v_hist_group_mismatch int;
  v_bad_active_schedules int;
  v_unarchived_inverted_sks int;
BEGIN
  IF current_database() NOT IN ('sigap_test', 'sigap_rewrite_dev')
     AND current_database() IS DISTINCT FROM NULLIF(current_setting('sigap.authorized_target_db', true), '') THEN
    RAISE EXCEPTION 'Unexpected target database: %', current_database();
  END IF;

  v_manifest := convert_from(decode(current_setting('sigap.manifest_b64'), 'base64'), 'UTF8')::jsonb;
  IF COALESCE((v_manifest->>'version')::int, 0) <> 1 THEN
    RAISE EXCEPTION 'Unsupported manifest version';
  END IF;

  v_auto_onboard := COALESCE((v_manifest->>'autoOnboardSingleGroupActiveTeachers')::boolean, true);
  v_apply_final_rules := COALESCE((v_manifest->>'applyFinalPutraCutoverRules')::boolean, false);

  -- 1. Apply explicit manifest entries first (disabled entries before enabled entries to satisfy collision guard).
  FOR v_elem IN
    SELECT value
    FROM jsonb_array_elements(COALESCE(v_manifest->'accounts', '[]'::jsonb))
    ORDER BY COALESCE((value->>'enable')::boolean, false) ASC
  LOOP
    v_match_by := COALESCE(v_elem->>'matchBy', '');
    v_identifier := COALESCE(v_elem->>'identifier', '');
    v_enable := COALESCE((v_elem->>'enable')::boolean, false);
    v_role_name := NULLIF(btrim(COALESCE(v_elem->>'roleName', '')), '');
    v_all_dormitories := COALESCE((v_elem->>'allDormitories')::boolean, false);

    SELECT COALESCE(array_agg(DISTINCT val ORDER BY val), ARRAY[]::text[])
    INTO v_groups
    FROM jsonb_array_elements_text(COALESCE(v_elem->'groupScopes', '[]'::jsonb)) AS val;

    IF EXISTS (SELECT 1 FROM unnest(v_groups) g WHERE g NOT IN ('PUTRA', 'PUTRI')) THEN
      RAISE EXCEPTION 'Invalid groupScope in manifest entry (must be PUTRA/PUTRI)';
    END IF;

    SELECT COALESCE(array_agg(DISTINCT val), ARRAY[]::text[])
    INTO v_dorm_names
    FROM jsonb_array_elements_text(COALESCE(v_elem->'dormitoryNames', '[]'::jsonb)) AS val;

    SELECT COALESCE(array_agg(DISTINCT val), ARRAY[]::text[])
    INTO v_dorm_ids_raw
    FROM jsonb_array_elements_text(COALESCE(v_elem->'dormitoryIds', '[]'::jsonb)) AS val;

    IF v_match_by = 'id' THEN
      SELECT count(*), min(id::text)::uuid INTO v_match_count, v_user_id
      FROM identity_users WHERE id::text = v_identifier;
    ELSIF v_match_by = 'legacyId' THEN
      SELECT count(*), min(id::text)::uuid INTO v_match_count, v_user_id
      FROM identity_users WHERE legacy_id = v_identifier;
    ELSIF v_match_by = 'username' THEN
      SELECT count(*), min(id::text)::uuid INTO v_match_count, v_user_id
      FROM identity_users WHERE username = v_identifier;
    ELSE
      RAISE EXCEPTION 'Unsupported matchBy value in manifest: %', v_match_by;
    END IF;

    IF v_match_count <> 1 OR v_user_id IS NULL THEN
      RAISE EXCEPTION 'Manifest entry failed strict single-user resolution (matchBy=%, count=%)', v_match_by, v_match_count;
    END IF;

    IF v_user_id = ANY(v_seen_users) THEN
      RAISE EXCEPTION 'Duplicate user in manifest accounts';
    END IF;
    v_seen_users := array_append(v_seen_users, v_user_id);

    IF v_role_name IS NOT NULL THEN
      SELECT id INTO v_role_id FROM identity_roles WHERE name = v_role_name;
      IF v_role_id IS NULL THEN
        RAISE EXCEPTION 'Unknown roleName in manifest: %', v_role_name;
      END IF;
    ELSE
      SELECT role_id INTO v_role_id FROM identity_users WHERE id = v_user_id;
    END IF;

    IF EXISTS (
      SELECT 1 FROM unnest(v_dorm_names) n
      WHERE NOT EXISTS (SELECT 1 FROM academic_dormitories d WHERE d.name = n)
    ) THEN
      RAISE EXCEPTION 'Unknown dormitoryName in manifest';
    END IF;

    IF EXISTS (
      SELECT 1 FROM unnest(v_dorm_ids_raw) did
      WHERE NOT EXISTS (SELECT 1 FROM academic_dormitories d WHERE d.id::text = did)
    ) THEN
      RAISE EXCEPTION 'Unknown dormitoryId in manifest';
    END IF;

    SELECT COALESCE(array_agg(DISTINCT d.id ORDER BY d.id), ARRAY[]::uuid[])
    INTO v_resolved_dorms
    FROM academic_dormitories d
    WHERE d.name = ANY(v_dorm_names) OR d.id::text = ANY(v_dorm_ids_raw);

    IF v_all_dormitories THEN
      IF NOT ('PUTRA' = ANY(v_groups) AND 'PUTRI' = ANY(v_groups)) THEN
        RAISE EXCEPTION 'Manifest entry with allDormitories=true must include both PUTRA and PUTRI';
      END IF;
      v_resolved_dorms := ARRAY[]::uuid[];
    ELSE
      IF EXISTS (
        SELECT 1 FROM academic_dormitories d
        WHERE d.id = ANY(v_resolved_dorms) AND NOT (d.group_scope = ANY(v_groups))
      ) THEN
        RAISE EXCEPTION 'Manifest entry assigns a dormitory whose group_scope is missing from groupScopes';
      END IF;
    END IF;

    IF v_enable THEN
      IF v_role_id IS NULL THEN
        RAISE EXCEPTION 'Enabled manifest account must have a role';
      END IF;
      IF cardinality(v_groups) = 0 THEN
        RAISE EXCEPTION 'Enabled manifest account must have at least one groupScope';
      END IF;
      IF NOT v_all_dormitories AND cardinality(v_resolved_dorms) = 0 THEN
        RAISE EXCEPTION 'Enabled manifest account with allDormitories=false must have at least one dormitory';
      END IF;
    END IF;

    SELECT
      u.enabled,
      u.role_id,
      u.all_dormitories,
      COALESCE((SELECT array_agg(g.group_scope ORDER BY g.group_scope) FROM access_user_groups g WHERE g.user_id = u.id), ARRAY[]::text[]),
      COALESCE((SELECT array_agg(ud.dormitory_id ORDER BY ud.dormitory_id) FROM access_user_dormitories ud WHERE ud.user_id = u.id), ARRAY[]::uuid[])
    INTO v_cur_enabled, v_cur_role_id, v_cur_all_dormitories, v_cur_groups, v_cur_dorms
    FROM identity_users u
    WHERE u.id = v_user_id;

    v_state_diff :=
      (v_cur_enabled IS DISTINCT FROM v_enable)
      OR (v_cur_role_id IS DISTINCT FROM v_role_id)
      OR (v_cur_all_dormitories IS DISTINCT FROM v_all_dormitories)
      OR (v_cur_groups IS DISTINCT FROM v_groups)
      OR (v_cur_dorms IS DISTINCT FROM v_resolved_dorms);

    IF v_state_diff THEN
      UPDATE identity_users
      SET enabled = v_enable,
          role_id = v_role_id,
          all_dormitories = v_all_dormitories
      WHERE id = v_user_id;

      DELETE FROM access_user_groups WHERE user_id = v_user_id;
      INSERT INTO access_user_groups(user_id, group_scope)
      SELECT v_user_id, unnest(v_groups)
      ON CONFLICT DO NOTHING;

      DELETE FROM access_user_dormitories WHERE user_id = v_user_id;
      INSERT INTO access_user_dormitories(user_id, dormitory_id)
      SELECT v_user_id, unnest(v_resolved_dorms)
      ON CONFLICT DO NOTHING;

      UPDATE access_scope_review
      SET resolved_at = now()
      WHERE user_id = v_user_id
        AND resolved_at IS NULL
        AND (v_all_dormitories OR dormitory_id = ANY(v_resolved_dorms));

      IF NOT v_enable THEN
        UPDATE identity_sessions
        SET revoked_at = now()
        WHERE user_id = v_user_id AND revoked_at IS NULL;

        IF EXISTS (
          SELECT 1 FROM identity_users other
          JOIN identity_users cur ON cur.id = v_user_id
          WHERE other.id <> cur.id AND lower(btrim(other.username)) = lower(btrim(cur.username))
        ) THEN
          UPDATE identity_users
          SET username = btrim(username) || '__dup_' || substr(replace(id::text, '-', ''), 1, 8)
          WHERE id = v_user_id
            AND position('__dup_' in username) = 0;
        END IF;
      END IF;

      INSERT INTO access_admin_audit_events(id, actor_id, request_id, action, target_id, details, outcome)
      VALUES (
        gen_random_uuid(),
        NULL,
        gen_random_uuid(),
        'user.access',
        v_user_id,
        jsonb_build_object(
          'operation', 'precutover-manifest-reconcile',
          'enabled', v_enable,
          'allDormitories', v_all_dormitories,
          'groupCount', cardinality(v_groups),
          'dormitoryCount', cardinality(v_resolved_dorms)
        ),
        'success'
      );

      v_manifest_changed := v_manifest_changed + 1;
    END IF;
  END LOOP;

  -- 2. Final Putra cutover rules (explicitly opted in via applyFinalPutraCutoverRules=true).
  IF v_apply_final_rules THEN
    -- 2a. Close expired, inverted-interval, and inactive-teacher active schedules (G1#2 + 2 legacy date anomalies).
    WITH closed AS (
      UPDATE academic_schedule_versions s
      SET active = false
      WHERE s.active
        AND (
          (s.valid_to IS NOT NULL AND s.valid_to < s.valid_from)
          OR (s.valid_to IS NOT NULL AND s.valid_to <= now())
          OR EXISTS (
            SELECT 1 FROM academic_teachers t
            WHERE t.id = s.teacher_id AND NOT t.active
          )
        )
      RETURNING s.id
    )
    SELECT count(*) INTO v_closed_schedules FROM closed;

    -- 2b. Reconcile colliding username groups deterministically:
    --     Priority: active & active_schedules > 0 & teacher_dormitories (PENGAJAR)
    --     OR non-PENGAJAR with access_scope_review hint (e.g., G5 OPERATOR_DORM).
    --     Groups with 0 active schedules and 0 user scope hints (G1, G4, G6, G9) stay disabled.
    FOR v_collision_rec IN
      WITH norm_groups AS (
        SELECT lower(btrim(username)) AS norm_u
        FROM identity_users
        GROUP BY lower(btrim(username))
        HAVING count(*) > 1
      ),
      candidates AS (
        SELECT
          ng.norm_u,
          u.id AS user_id,
          COALESCE(r.name, '') AS role_name,
          (t.active IS TRUE) AS t_active,
          COALESCE((SELECT count(*) FROM academic_schedule_versions s WHERE s.teacher_id = t.id AND s.active), 0) AS active_sched,
          COALESCE((SELECT count(*) FROM academic_teacher_dormitories td WHERE td.teacher_id = t.id), 0) AS t_dorm_cnt,
          COALESCE((SELECT array_agg(DISTINCT d.group_scope ORDER BY d.group_scope) FROM academic_teacher_dormitories td JOIN academic_dormitories d ON d.id = td.dormitory_id WHERE td.teacher_id = t.id), ARRAY[]::text[]) AS t_groups,
          COALESCE((SELECT array_agg(DISTINCT td.dormitory_id ORDER BY td.dormitory_id) FROM academic_teacher_dormitories td WHERE td.teacher_id = t.id), ARRAY[]::uuid[]) AS t_dorms,
          COALESCE((SELECT count(*) FROM access_scope_review rv WHERE rv.user_id = u.id), 0) AS hint_cnt,
          COALESCE((SELECT array_agg(DISTINCT d.group_scope ORDER BY d.group_scope) FROM access_scope_review rv JOIN academic_dormitories d ON d.id = rv.dormitory_id WHERE rv.user_id = u.id), ARRAY[]::text[]) AS hint_groups,
          COALESCE((SELECT array_agg(DISTINCT rv.dormitory_id ORDER BY rv.dormitory_id) FROM access_scope_review rv WHERE rv.user_id = u.id), ARRAY[]::uuid[]) AS hint_dorms
        FROM identity_users u
        JOIN norm_groups ng ON ng.norm_u = lower(btrim(u.username))
        LEFT JOIN identity_roles r ON r.id = u.role_id
        LEFT JOIN academic_teachers t ON t.user_id = u.id
        WHERE NOT (u.id = ANY(v_seen_users))
          AND u.password_hash ~ '^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$'
      ),
      eligible AS (
        SELECT
          c.*,
          CASE
            WHEN c.role_name = 'PENGAJAR' AND c.t_active AND c.active_sched > 0 AND c.t_dorm_cnt >= 1 AND cardinality(c.t_groups) = 1 THEN 1
            WHEN c.role_name <> 'PENGAJAR' AND c.hint_cnt > 0 THEN 2
            ELSE 0
          END AS eligibility_tier
        FROM candidates c
      ),
      ranked AS (
        SELECT
          e.*,
          count(*) FILTER (WHERE eligibility_tier > 0) OVER (PARTITION BY norm_u) AS eligible_in_group,
          row_number() OVER (
            PARTITION BY norm_u
            ORDER BY
              CASE WHEN eligibility_tier = 1 THEN 100 WHEN eligibility_tier = 2 THEN 50 ELSE 0 END DESC,
              active_sched DESC,
              t_dorm_cnt DESC,
              hint_cnt DESC,
              user_id
          ) AS rk
        FROM eligible e
      )
      SELECT
        user_id,
        (eligibility_tier > 0 AND rk = 1) AS target_enabled,
        CASE
          WHEN eligibility_tier = 1 AND rk = 1 THEN t_groups
          WHEN eligibility_tier = 2 AND rk = 1 THEN hint_groups
          ELSE ARRAY[]::text[]
        END AS target_groups,
        CASE
          WHEN eligibility_tier = 1 AND rk = 1 THEN t_dorms
          WHEN eligibility_tier = 2 AND rk = 1 THEN hint_dorms
          ELSE ARRAY[]::uuid[]
        END AS target_dorms,
        eligible_in_group
      FROM ranked
      -- Process disabled/losing accounts BEFORE enabled winner so identity_guard_username_collision passes.
      ORDER BY norm_u, (eligibility_tier > 0 AND rk = 1) ASC, rk DESC
    LOOP
      IF v_collision_rec.eligible_in_group > 1 THEN
        RAISE EXCEPTION 'Ambiguous colliding group has >1 active eligible candidate';
      END IF;

      v_seen_users := array_append(v_seen_users, v_collision_rec.user_id);

      SELECT
        u.enabled,
        u.all_dormitories,
        COALESCE((SELECT array_agg(g.group_scope ORDER BY g.group_scope) FROM access_user_groups g WHERE g.user_id = u.id), ARRAY[]::text[]),
        COALESCE((SELECT array_agg(ud.dormitory_id ORDER BY ud.dormitory_id) FROM access_user_dormitories ud WHERE ud.user_id = u.id), ARRAY[]::uuid[])
      INTO v_cur_enabled, v_cur_all_dormitories, v_cur_groups, v_cur_dorms
      FROM identity_users u
      WHERE u.id = v_collision_rec.user_id;

      IF v_collision_rec.target_enabled THEN
        v_state_diff :=
          (v_cur_enabled IS DISTINCT FROM true)
          OR (v_cur_all_dormitories IS DISTINCT FROM false)
          OR EXISTS (SELECT 1 FROM unnest(v_collision_rec.target_groups) req WHERE NOT (req = ANY(v_cur_groups)))
          OR EXISTS (SELECT 1 FROM unnest(v_collision_rec.target_dorms) req WHERE NOT (req = ANY(v_cur_dorms)));

        IF v_state_diff THEN
          UPDATE identity_users
          SET enabled = true, all_dormitories = false
          WHERE id = v_collision_rec.user_id;

          INSERT INTO access_user_groups(user_id, group_scope)
          SELECT v_collision_rec.user_id, unnest(v_collision_rec.target_groups)
          ON CONFLICT DO NOTHING;

          INSERT INTO access_user_dormitories(user_id, dormitory_id)
          SELECT v_collision_rec.user_id, unnest(v_collision_rec.target_dorms)
          ON CONFLICT DO NOTHING;

          UPDATE access_scope_review
          SET resolved_at = now()
          WHERE user_id = v_collision_rec.user_id
            AND resolved_at IS NULL
            AND dormitory_id = ANY(v_collision_rec.target_dorms);

          INSERT INTO access_admin_audit_events(id, actor_id, request_id, action, target_id, details, outcome)
          VALUES (
            gen_random_uuid(),
            NULL,
            gen_random_uuid(),
            'user.access',
            v_collision_rec.user_id,
            jsonb_build_object(
              'operation', 'precutover-collision-reconcile',
              'enabled', true,
              'groupCount', cardinality(v_collision_rec.target_groups),
              'dormitoryCount', cardinality(v_collision_rec.target_dorms)
            ),
            'success'
          );

          v_final_users_updated := v_final_users_updated + 1;
        END IF;
      ELSE
        IF v_cur_enabled THEN
          UPDATE identity_users SET enabled = false WHERE id = v_collision_rec.user_id;
          UPDATE identity_sessions SET revoked_at = now() WHERE user_id = v_collision_rec.user_id AND revoked_at IS NULL;
          v_final_users_updated := v_final_users_updated + 1;
        END IF;

        IF v_collision_rec.eligible_in_group > 0 AND EXISTS (
          SELECT 1 FROM identity_users other
          JOIN identity_users cur ON cur.id = v_collision_rec.user_id
          WHERE other.id <> cur.id AND lower(btrim(other.username)) = lower(btrim(cur.username))
        ) THEN
          UPDATE identity_users
          SET username = btrim(username) || '__dup_' || substr(replace(id::text, '-', ''), 1, 8)
          WHERE id = v_collision_rec.user_id
            AND position('__dup_' in username) = 0;
          v_final_users_updated := v_final_users_updated + 1;
        END IF;
      END IF;
    END LOOP;

    -- 2c. Activate all remaining non-PENGAJAR legacy staff accounts:
    --     ADMIN -> all_dormitories=true + PUTRA,PUTRI
    --     KEAMANAN/KESEHATAN -> PUTRA + all PUTRA dormitories (until PUTRI accounts are created separately)
    --     Other roles (OPERATOR_DORM, ACADEMIC, TIMDIS_DORM, OPERATOR_PUSAT, KEPDAR) -> derive from access_scope_review hints
    SELECT COALESCE(array_agg(d.id ORDER BY d.id), ARRAY[]::uuid[])
    INTO v_putra_dorm_ids
    FROM academic_dormitories d
    WHERE d.group_scope = 'PUTRA';

    FOR v_staff_rec IN
      SELECT
        u.id AS user_id,
        r.name AS role_name,
        u.enabled AS cur_enabled,
        u.all_dormitories AS cur_all_dormitories,
        COALESCE((SELECT array_agg(DISTINCT d.group_scope ORDER BY d.group_scope) FROM access_scope_review rv JOIN academic_dormitories d ON d.id = rv.dormitory_id WHERE rv.user_id = u.id), ARRAY[]::text[]) AS hint_groups,
        COALESCE((SELECT array_agg(DISTINCT rv.dormitory_id ORDER BY rv.dormitory_id) FROM access_scope_review rv WHERE rv.user_id = u.id), ARRAY[]::uuid[]) AS hint_dorms
      FROM identity_users u
      JOIN identity_roles r ON r.id = u.role_id
      WHERE u.legacy_id IS NOT NULL
        AND r.name <> 'PENGAJAR'
        AND NOT (u.id = ANY(v_seen_users))
        AND u.password_hash ~ '^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$'
      ORDER BY r.name, u.id
    LOOP
      v_seen_users := array_append(v_seen_users, v_staff_rec.user_id);

      IF v_staff_rec.role_name = 'ADMIN' THEN
        v_all_dormitories := true;
        v_groups := ARRAY['PUTRA', 'PUTRI'];
        v_resolved_dorms := ARRAY[]::uuid[];
      ELSIF v_staff_rec.role_name IN ('KEAMANAN', 'KESEHATAN') THEN
        v_all_dormitories := false;
        v_groups := ARRAY['PUTRA'];
        v_resolved_dorms := v_putra_dorm_ids;
      ELSE
        v_all_dormitories := false;
        v_groups := v_staff_rec.hint_groups;
        v_resolved_dorms := v_staff_rec.hint_dorms;
      END IF;

      IF cardinality(v_groups) = 0 OR (NOT v_all_dormitories AND cardinality(v_resolved_dorms) = 0) THEN
        RAISE EXCEPTION 'Staff account missing scope hints for final activation (role=%)', v_staff_rec.role_name;
      END IF;

      SELECT
        COALESCE((SELECT array_agg(g.group_scope ORDER BY g.group_scope) FROM access_user_groups g WHERE g.user_id = v_staff_rec.user_id), ARRAY[]::text[]),
        COALESCE((SELECT array_agg(ud.dormitory_id ORDER BY ud.dormitory_id) FROM access_user_dormitories ud WHERE ud.user_id = v_staff_rec.user_id), ARRAY[]::uuid[])
      INTO v_cur_groups, v_cur_dorms;

      v_state_diff :=
        (v_staff_rec.cur_enabled IS DISTINCT FROM true)
        OR (v_staff_rec.cur_all_dormitories IS DISTINCT FROM v_all_dormitories)
        OR EXISTS (SELECT 1 FROM unnest(v_groups) req WHERE NOT (req = ANY(v_cur_groups)))
        OR (NOT v_all_dormitories AND EXISTS (SELECT 1 FROM unnest(v_resolved_dorms) req WHERE NOT (req = ANY(v_cur_dorms))));

      IF v_state_diff THEN
        UPDATE identity_users
        SET enabled = true,
            all_dormitories = (v_staff_rec.cur_all_dormitories OR v_all_dormitories)
        WHERE id = v_staff_rec.user_id;

        INSERT INTO access_user_groups(user_id, group_scope)
        SELECT v_staff_rec.user_id, unnest(v_groups)
        ON CONFLICT DO NOTHING;

        IF NOT v_all_dormitories THEN
          INSERT INTO access_user_dormitories(user_id, dormitory_id)
          SELECT v_staff_rec.user_id, unnest(v_resolved_dorms)
          ON CONFLICT DO NOTHING;
        END IF;

        UPDATE access_scope_review
        SET resolved_at = now()
        WHERE user_id = v_staff_rec.user_id
          AND resolved_at IS NULL
          AND (v_all_dormitories OR dormitory_id = ANY(v_resolved_dorms));

        INSERT INTO access_admin_audit_events(id, actor_id, request_id, action, target_id, details, outcome)
        VALUES (
          gen_random_uuid(),
          NULL,
          gen_random_uuid(),
          'user.access',
          v_staff_rec.user_id,
          jsonb_build_object(
            'operation', 'precutover-staff-onboarding',
            'roleName', v_staff_rec.role_name,
            'allDormitories', v_all_dormitories,
            'groupCount', cardinality(v_groups),
            'dormitoryCount', cardinality(v_resolved_dorms)
          ),
          'success'
        );

        v_final_users_updated := v_final_users_updated + 1;
      END IF;
    END LOOP;

    -- 2d. Purge PUTRI student records (group_scope='PUTRI' or NIS prefix 'B') so PUTRI students can be entered fresh later.
    --     Master academic_dormitories and academic_classes for PUTRI are preserved.
    SELECT
      COALESCE(array_agg(id), ARRAY[]::uuid[]),
      COALESCE(array_agg(legacy_id) FILTER (WHERE legacy_id IS NOT NULL), ARRAY[]::text[])
    INTO v_putri_student_ids, v_putri_legacy_ids
    FROM academic_students
    WHERE group_scope = 'PUTRI' OR nis ~ '^B';

    IF cardinality(v_putri_student_ids) > 0 THEN
      DELETE FROM academic_attendance_records WHERE student_id = ANY(v_putri_student_ids);
      DELETE FROM academic_exam_results WHERE registration_id IN (
        SELECT id FROM academic_exam_registrations WHERE student_id = ANY(v_putri_student_ids)
      );
      DELETE FROM academic_exam_registrations WHERE student_id = ANY(v_putri_student_ids);
      DELETE FROM academic_legacy_attendance_records WHERE student_id = ANY(v_putri_student_ids);
      DELETE FROM academic_legacy_permits WHERE student_id = ANY(v_putri_student_ids);
      DELETE FROM academic_legacy_student_exit WHERE student_id = ANY(v_putri_student_ids);
      DELETE FROM academic_migration_excluded_students WHERE student_id = ANY(v_putri_student_ids);
      DELETE FROM academic_student_class_history WHERE student_id = ANY(v_putri_student_ids);
      DELETE FROM academic_student_dormitory_history WHERE student_id = ANY(v_putri_student_ids);
      DELETE FROM academic_student_lifecycle_events WHERE student_id = ANY(v_putri_student_ids);
      DELETE FROM health_visits WHERE student_id = ANY(v_putri_student_ids);
      DELETE FROM leadership_assignments WHERE student_id = ANY(v_putri_student_ids);
      DELETE FROM security_gate_passes WHERE student_id = ANY(v_putri_student_ids);
      DELETE FROM student_mutation_audit_events WHERE target_id = ANY(v_putri_student_ids);
      DELETE FROM survey_responses WHERE student_id = ANY(v_putri_student_ids);

      WITH del_stu AS (
        DELETE FROM academic_students WHERE id = ANY(v_putri_student_ids) RETURNING id
      )
      SELECT count(*) INTO v_deleted_putri_students FROM del_stu;

      DELETE FROM local_migration_exceptions
      WHERE entity_type = 'student' AND legacy_id = ANY(v_putri_legacy_ids);
    END IF;

    -- Delete NO_DORMITORY legacy student exceptions for B-prefix PUTRI as well.
    DELETE FROM local_migration_exceptions ex
    WHERE ex.entity_type = 'student'
      AND ex.reason = 'DORMITORY_GROUP_MISMATCH_OR_MISSING'
      AND NOT EXISTS (SELECT 1 FROM academic_students s WHERE s.legacy_id = ex.legacy_id);

    -- 2e. For remaining PUTRA (prefix A) students, remove mismatched PUTRI dormitory history rows.
    WITH del_hist AS (
      DELETE FROM academic_student_dormitory_history h
      USING academic_dormitories d
      WHERE h.dormitory_id = d.id
        AND d.group_scope = 'PUTRI'
      RETURNING h.id
    )
    SELECT count(*) INTO v_deleted_mismatch_hist FROM del_hist;

    -- 2f. Graduate INACTIVE students who still occupy an active dormitory or class at their last dormitory.
    WITH targets AS (
      SELECT id, COALESCE(dormitory_id, last_dormitory_id) AS last_dorm
      FROM academic_students
      WHERE status = 'INACTIVE' AND (dormitory_id IS NOT NULL OR class_id IS NOT NULL)
    ),
    close_dorm_h AS (
      UPDATE academic_student_dormitory_history h
      SET status = 'GRADUATED',
          end_at = COALESCE(h.end_at, now() AT TIME ZONE 'Asia/Jakarta'),
          end_time_basis = COALESCE(h.end_time_basis, 'ASIA_JAKARTA')
      FROM targets tg
      WHERE h.student_id = tg.id AND h.status = 'ACTIVE'
    ),
    close_class_h AS (
      UPDATE academic_student_class_history h
      SET status = 'GRADUATED',
          end_at = COALESCE(h.end_at, now() AT TIME ZONE 'Asia/Jakarta'),
          end_time_basis = COALESCE(h.end_time_basis, 'ASIA_JAKARTA')
      FROM targets tg
      WHERE h.student_id = tg.id AND h.status = 'STUDYING'
    ),
    grad_stu AS (
      UPDATE academic_students st
      SET status = 'GRADUATED',
          last_dormitory_id = tg.last_dorm,
          dormitory_id = NULL,
          class_id = NULL
      FROM targets tg
      WHERE st.id = tg.id
      RETURNING st.id
    )
    SELECT count(*) INTO v_graduated_inactive FROM grad_stu;

    -- 2g. Backfill last_dormitory_id for exited students with unambiguous dormitory history.
    UPDATE academic_students st
    SET last_dormitory_id = (
      SELECT h.dormitory_id
      FROM academic_student_dormitory_history h
      JOIN academic_dormitories hd ON hd.id = h.dormitory_id AND hd.group_scope = st.group_scope
      WHERE h.student_id = st.id
        AND NOT EXISTS (
          SELECT 1 FROM academic_student_dormitory_history other
          WHERE other.student_id = st.id
            AND (other.start_at > h.start_at OR (other.start_at = h.start_at AND other.dormitory_id <> h.dormitory_id))
        )
      LIMIT 1
    )
    WHERE st.status <> 'ACTIVE'
      AND st.dormitory_id IS NULL
      AND st.last_dormitory_id IS NULL;

    -- 2h. Soft-delete legacy inverted SKS versions that already have an active replacement.
    WITH archived_sks AS (
      UPDATE academic_sks_versions sv
      SET deleted_at = COALESCE(sv.deleted_at, now() AT TIME ZONE 'Asia/Jakarta'),
          deleted_time_basis = CASE WHEN sv.deleted_at IS NULL THEN 'ASIA_JAKARTA' ELSE sv.deleted_time_basis END
      WHERE sv.deleted_at IS NULL
        AND sv.valid_to IS NOT NULL
        AND sv.valid_to < sv.valid_from
        AND EXISTS (
          SELECT 1 FROM academic_sks_versions cur
          WHERE cur.track_id = sv.track_id
            AND cur.sks_key = sv.sks_key
            AND cur.id <> sv.id
            AND cur.deleted_at IS NULL
            AND (cur.valid_to IS NULL OR cur.valid_to >= now())
        )
      RETURNING sv.id
    )
    SELECT count(*) INTO v_archived_inverted_sks FROM archived_sks;

    -- 2i. Ensure legacy ADMIN role has full permissions equivalent to LOCAL_PREVIEW.
    WITH admin_perms_added AS (
      INSERT INTO access_role_permissions (role_id, permission_id)
      SELECT r.id, p.id
      FROM identity_roles r
      CROSS JOIN access_permissions p
      WHERE r.name = 'ADMIN'
      ON CONFLICT (role_id, permission_id) DO NOTHING
      RETURNING role_id
    ),
    admin_role_summary AS (
      SELECT role_id, count(*) AS added_count
      FROM admin_perms_added
      GROUP BY role_id
    )
    INSERT INTO access_admin_audit_events (id, actor_id, request_id, action, target_id, details, outcome)
    SELECT
      gen_random_uuid(),
      NULL,
      gen_random_uuid(),
      'role.update',
      s.role_id,
      jsonb_build_object(
        'operation', 'final-putra-cutover-admin-full-permissions',
        'addedPermissions', s.added_count
      ),
      'success'
    FROM admin_role_summary s;
  END IF;

  -- 3. Deterministic single-group onboarding for non-colliding active PENGAJAR users.
  IF v_auto_onboard THEN
    FOR v_teacher_rec IN
      WITH norm_counts AS (
        SELECT id, lower(btrim(username)) AS norm_u,
               count(*) OVER (PARTITION BY lower(btrim(username))) AS norm_cnt
        FROM identity_users
      ),
      teacher_dorms AS (
        SELECT
          t.id AS teacher_id,
          t.user_id,
          array_agg(DISTINCT d.group_scope ORDER BY d.group_scope) AS scopes,
          array_agg(DISTINCT td.dormitory_id ORDER BY td.dormitory_id) AS dorms
        FROM academic_teachers t
        JOIN academic_teacher_dormitories td ON td.teacher_id = t.id
        JOIN academic_dormitories d ON d.id = td.dormitory_id
        WHERE t.active
        GROUP BY t.id, t.user_id
      )
      SELECT
        u.id AS user_id,
        u.enabled AS cur_enabled,
        td.scopes[1] AS target_group,
        td.dorms AS target_dorms
      FROM identity_users u
      JOIN identity_roles r ON r.id = u.role_id
      JOIN norm_counts nc ON nc.id = u.id
      JOIN teacher_dorms td ON td.user_id = u.id
      WHERE r.name = 'PENGAJAR'
        AND NOT (u.id = ANY(v_seen_users))
        AND nc.norm_cnt = 1
        AND position('__dup_' in u.username) = 0
        AND u.password_hash ~ '^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$'
        AND cardinality(td.scopes) = 1
        AND cardinality(td.dorms) >= 1
      ORDER BY u.id
    LOOP
      SELECT
        COALESCE((SELECT array_agg(g.group_scope ORDER BY g.group_scope) FROM access_user_groups g WHERE g.user_id = v_teacher_rec.user_id), ARRAY[]::text[]),
        COALESCE((SELECT array_agg(ud.dormitory_id ORDER BY ud.dormitory_id) FROM access_user_dormitories ud WHERE ud.user_id = v_teacher_rec.user_id), ARRAY[]::uuid[])
      INTO v_cur_groups, v_cur_dorms;

      IF NOT v_teacher_rec.cur_enabled
         OR NOT (v_teacher_rec.target_group = ANY(v_cur_groups))
         OR EXISTS (SELECT 1 FROM unnest(v_teacher_rec.target_dorms) req WHERE NOT (req = ANY(v_cur_dorms)))
      THEN
        INSERT INTO access_user_groups(user_id, group_scope)
        VALUES (v_teacher_rec.user_id, v_teacher_rec.target_group)
        ON CONFLICT DO NOTHING;

        INSERT INTO access_user_dormitories(user_id, dormitory_id)
        SELECT v_teacher_rec.user_id, unnest(v_teacher_rec.target_dorms)
        ON CONFLICT DO NOTHING;

        UPDATE access_scope_review
        SET resolved_at = now()
        WHERE user_id = v_teacher_rec.user_id
          AND resolved_at IS NULL
          AND dormitory_id = ANY(v_teacher_rec.target_dorms);

        UPDATE identity_users
        SET enabled = true
        WHERE id = v_teacher_rec.user_id AND NOT enabled;

        INSERT INTO access_admin_audit_events(id, actor_id, request_id, action, target_id, details, outcome)
        VALUES (
          gen_random_uuid(),
          NULL,
          gen_random_uuid(),
          'user.access',
          v_teacher_rec.user_id,
          jsonb_build_object(
            'operation', 'precutover-teacher-onboarding',
            'groupScope', v_teacher_rec.target_group,
            'dormitoryCount', cardinality(v_teacher_rec.target_dorms)
          ),
          'success'
        );

        v_teacher_onboarded := v_teacher_onboarded + 1;
      END IF;
    END LOOP;
  END IF;

  -- 3b. Deterministic 1-to-1 legacy homeroom matching from academic_classes.teacher_name.
  IF v_apply_final_rules THEN
    WITH candidates AS (
      SELECT
        c.id AS class_id,
        t.id AS teacher_id,
        count(*) OVER (PARTITION BY c.id) AS teachers_for_class,
        count(*) OVER (PARTITION BY t.id) AS classes_for_teacher
      FROM academic_classes c
      JOIN academic_teachers t
        ON lower(btrim(t.name)) = lower(btrim(c.teacher_name))
      WHERE c.active IS TRUE
        AND NULLIF(btrim(c.teacher_name), '') IS NOT NULL
        AND t.active IS TRUE
        AND EXISTS (
          SELECT 1 FROM academic_teacher_dormitories td
          WHERE td.teacher_id = t.id AND td.dormitory_id = c.dormitory_id
        )
        AND NOT EXISTS (
          SELECT 1 FROM academic_class_homeroom_assignments h
          WHERE h.class_id = c.id AND h.valid_to IS NULL
        )
        AND NOT EXISTS (
          SELECT 1 FROM academic_class_homeroom_assignments h
          WHERE h.teacher_id = t.id AND h.valid_to IS NULL
        )
    ),
    inserted_homerooms AS (
      INSERT INTO academic_class_homeroom_assignments (id, class_id, teacher_id, valid_from)
      SELECT gen_random_uuid(), class_id, teacher_id, clock_timestamp()
      FROM candidates
      WHERE teachers_for_class = 1 AND classes_for_teacher = 1
      ON CONFLICT DO NOTHING
      RETURNING class_id
    ),
    audit_homerooms AS (
      INSERT INTO academic_teacher_audit_events (id, actor_id, request_id, action, outcome, target_id)
      SELECT gen_random_uuid(), NULL, gen_random_uuid(), 'homeroom.assign', 'success', class_id
      FROM inserted_homerooms
    )
    SELECT count(*) INTO v_matched_homerooms FROM inserted_homerooms;
  END IF;

  -- 4. Post-reconciliation safety invariants (fail transaction on any violation).
  SELECT count(*) INTO v_missing_scope_count
  FROM identity_users u
  WHERE u.enabled
    AND NOT u.all_dormitories
    AND (
      NOT EXISTS (SELECT 1 FROM access_user_groups g WHERE g.user_id = u.id)
      OR NOT EXISTS (SELECT 1 FROM access_user_dormitories d WHERE d.user_id = u.id)
    );
  IF v_missing_scope_count > 0 THEN
    RAISE EXCEPTION 'Invariant failed: % enabled account(s) have empty group or dormitory scope', v_missing_scope_count;
  END IF;

  SELECT count(*) INTO v_bad_dorm_scope_count
  FROM access_user_dormitories ud
  JOIN academic_dormitories d ON d.id = ud.dormitory_id
  WHERE NOT EXISTS (
    SELECT 1 FROM access_user_groups g
    WHERE g.user_id = ud.user_id AND g.group_scope = d.group_scope
  );
  IF v_bad_dorm_scope_count > 0 THEN
    RAISE EXCEPTION 'Invariant failed: % dormitory grant(s) lack matching group_scope', v_bad_dorm_scope_count;
  END IF;

  SELECT count(*) INTO v_colliding_enabled_count
  FROM (
    SELECT lower(btrim(username))
    FROM identity_users
    WHERE enabled
    GROUP BY lower(btrim(username))
    HAVING count(*) > 1
  ) dup;
  IF v_colliding_enabled_count > 0 THEN
    RAISE EXCEPTION 'Invariant failed: % normalized username group(s) still collide among enabled users', v_colliding_enabled_count;
  END IF;

  SELECT count(*) INTO v_hidden_teacher_schedules
  FROM academic_schedule_versions s
  JOIN academic_classes c ON c.id = s.class_id
  JOIN academic_teachers t ON t.id = s.teacher_id
  JOIN identity_users u ON u.id = t.user_id
  WHERE s.active
    AND t.active
    AND u.enabled
    AND c.dormitory_id NOT IN (SELECT dormitory_id FROM access_manageable_dormitories(u.id));
  IF v_hidden_teacher_schedules > 0 THEN
    RAISE EXCEPTION 'Invariant failed: % active schedule(s) of enabled active teachers remain outside their manageable dormitories', v_hidden_teacher_schedules;
  END IF;

  SELECT count(*) INTO v_req_perm_missing
  FROM (
    VALUES ('attendance', 'view'), ('attendance', 'create'), ('teacher.schedule', 'view')
  ) AS req(resource, action)
  WHERE NOT EXISTS (
    SELECT 1
    FROM identity_roles r
    JOIN access_role_permissions arp ON arp.role_id = r.id
    JOIN access_permissions ap ON ap.id = arp.permission_id
    WHERE r.name = 'PENGAJAR' AND ap.resource = req.resource AND ap.action = req.action
  );
  IF v_req_perm_missing > 0 THEN
    RAISE EXCEPTION 'Invariant failed: PENGAJAR role is missing % required permission(s)', v_req_perm_missing;
  END IF;

  IF v_apply_final_rules THEN
    SELECT count(*) INTO v_remaining_putri_students
    FROM academic_students WHERE group_scope = 'PUTRI' OR nis ~ '^B';
    IF v_remaining_putri_students > 0 THEN
      RAISE EXCEPTION 'Invariant failed: % PUTRI/B-prefix student(s) remain after pruning', v_remaining_putri_students;
    END IF;

    SELECT count(*) INTO v_active_students_no_dorm
    FROM academic_students WHERE status = 'ACTIVE' AND dormitory_id IS NULL;
    IF v_active_students_no_dorm > 0 THEN
      RAISE EXCEPTION 'Invariant failed: % ACTIVE student(s) still lack dormitory_id', v_active_students_no_dorm;
    END IF;

    SELECT count(*) INTO v_non_active_in_dorm
    FROM academic_students WHERE status <> 'ACTIVE' AND (dormitory_id IS NOT NULL OR class_id IS NOT NULL);
    IF v_non_active_in_dorm > 0 THEN
      RAISE EXCEPTION 'Invariant failed: % non-ACTIVE student(s) still reference active dormitory or class', v_non_active_in_dorm;
    END IF;

    SELECT count(*) INTO v_hist_group_mismatch
    FROM academic_student_dormitory_history h
    JOIN academic_students st ON st.id = h.student_id
    JOIN academic_dormitories d ON d.id = h.dormitory_id
    WHERE d.group_scope <> st.group_scope;
    IF v_hist_group_mismatch > 0 THEN
      RAISE EXCEPTION 'Invariant failed: % dormitory history row(s) still mismatch student group_scope', v_hist_group_mismatch;
    END IF;

    SELECT count(*) INTO v_bad_active_schedules
    FROM academic_schedule_versions s
    WHERE s.active
      AND (
        (s.valid_to IS NOT NULL AND s.valid_to < s.valid_from)
        OR (s.valid_to IS NOT NULL AND s.valid_to <= now())
        OR EXISTS (SELECT 1 FROM academic_teachers t WHERE t.id = s.teacher_id AND NOT t.active)
      );
    IF v_bad_active_schedules > 0 THEN
      RAISE EXCEPTION 'Invariant failed: % invalid or inactive-teacher active schedule(s) remain', v_bad_active_schedules;
    END IF;

    SELECT count(*) INTO v_unarchived_inverted_sks
    FROM academic_sks_versions
    WHERE deleted_at IS NULL
      AND valid_to IS NOT NULL
      AND valid_to < valid_from;
    IF v_unarchived_inverted_sks > 0 THEN
      RAISE EXCEPTION 'Invariant failed: % unarchived inverted SKS version(s) remain', v_unarchived_inverted_sks;
    END IF;

    IF EXISTS (
      SELECT 1
      FROM identity_roles r
      CROSS JOIN access_permissions p
      WHERE r.name = 'ADMIN'
        AND NOT EXISTS (
          SELECT 1
          FROM access_role_permissions arp
          WHERE arp.role_id = r.id AND arp.permission_id = p.id
        )
    ) THEN
      RAISE EXCEPTION 'Invariant failed: ADMIN role is missing permissions present in access_permissions';
    END IF;
  END IF;

  RAISE NOTICE 'reconcile_summary manifest_changed=% final_users=% teacher_onboarded=% matched_homerooms=% closed_schedules=% deleted_putri_students=% deleted_mismatch_hist=% graduated_inactive=% archived_inverted_sks=%',
    v_manifest_changed, v_final_users_updated, v_teacher_onboarded, v_matched_homerooms, v_closed_schedules, v_deleted_putri_students, v_deleted_mismatch_hist, v_graduated_inactive, v_archived_inverted_sks;
END $$;

SELECT
  'reconcile_result' AS section,
  count(*) AS total_users,
  count(*) FILTER (WHERE enabled) AS enabled_users,
  count(*) FILTER (WHERE NOT enabled) AS disabled_users,
  count(*) FILTER (WHERE enabled AND EXISTS (SELECT 1 FROM identity_roles r WHERE r.id = role_id AND r.name = 'PENGAJAR')) AS enabled_pengajar,
  count(*) FILTER (WHERE enabled AND NOT all_dormitories AND (
    NOT EXISTS (SELECT 1 FROM access_user_groups g WHERE g.user_id = identity_users.id)
    OR NOT EXISTS (SELECT 1 FROM access_user_dormitories d WHERE d.user_id = identity_users.id)
  )) AS enabled_missing_scope,
  (SELECT count(*) FROM academic_students) AS students_remaining,
  (SELECT count(*) FROM academic_schedule_versions WHERE active) AS active_schedules_remaining,
  (SELECT count(*) FROM academic_class_homeroom_assignments WHERE valid_to IS NULL) AS active_homerooms_remaining
FROM identity_users;

COMMIT;
