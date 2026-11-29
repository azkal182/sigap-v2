\set ON_ERROR_STOP on

-- Hanya boleh dijalankan oleh runner terhadap database sementara di container
-- terisolasi. Ini tabel eksperimen, bukan schema atau migrasi rewrite final.
BEGIN;
SET LOCAL client_min_messages = warning;
CREATE SCHEMA IF NOT EXISTS rehearsal;
CREATE TABLE IF NOT EXISTS rehearsal.id_map (
    source_table text NOT NULL,
    source_key jsonb NOT NULL,
    target_id uuid NOT NULL DEFAULT gen_random_uuid(),
    PRIMARY KEY (source_table, source_key),
    UNIQUE (target_id)
);
-- Contains sensitive source fields (including password hashes) only inside the
-- disposable database. Never emit payloads in logs or retain this schema.
CREATE TABLE IF NOT EXISTS rehearsal.source_archive (
    source_table text NOT NULL,
    source_key jsonb NOT NULL,
    source_row jsonb NOT NULL,
    PRIMARY KEY (source_table, source_key),
    FOREIGN KEY (source_table, source_key) REFERENCES rehearsal.id_map(source_table, source_key)
);

CREATE OR REPLACE FUNCTION rehearsal.populate_id_map() RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    t record;
    key_expr text;
BEGIN
    FOR t IN
        SELECT c.oid, c.relname
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
        ORDER BY c.relname
    LOOP
        SELECT string_agg(format('%L, to_jsonb(src.%I)', a.attname, a.attname), ', ' ORDER BY k.ord)
        INTO key_expr
        FROM pg_index i
        CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS k(attnum, ord)
        JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
        WHERE i.indrelid = t.oid AND i.indisprimary;
        IF key_expr IS NULL THEN
            RAISE EXCEPTION 'source table has no primary key: %', t.relname;
        END IF;
        EXECUTE format(
            'INSERT INTO rehearsal.id_map (source_table, source_key) '
            'SELECT %L, jsonb_build_object(%s) FROM public.%I src '
            'ON CONFLICT (source_table, source_key) DO NOTHING',
            t.relname, key_expr, t.relname
        );
        EXECUTE format(
            'INSERT INTO rehearsal.source_archive (source_table, source_key, source_row) '
            'SELECT %L, jsonb_build_object(%s), to_jsonb(src) FROM public.%I src '
            'ON CONFLICT (source_table, source_key) DO NOTHING',
            t.relname, key_expr, t.relname
        );
    END LOOP;
END;
$$;

SELECT rehearsal.populate_id_map();
CREATE TEMP TABLE first_pass ON COMMIT DROP AS SELECT * FROM rehearsal.id_map;
CREATE TABLE IF NOT EXISTS rehearsal.first_session_snapshot AS SELECT * FROM rehearsal.id_map;
SELECT rehearsal.populate_id_map();

DO $$
BEGIN
    IF EXISTS ((SELECT * FROM first_pass EXCEPT SELECT * FROM rehearsal.id_map)
               UNION ALL (SELECT * FROM rehearsal.id_map EXCEPT SELECT * FROM first_pass)) THEN
        RAISE EXCEPTION 'mapping changed across retry';
    END IF;
    IF EXISTS ((SELECT * FROM rehearsal.first_session_snapshot EXCEPT SELECT * FROM rehearsal.id_map)
               UNION ALL (SELECT * FROM rehearsal.id_map EXCEPT SELECT * FROM rehearsal.first_session_snapshot)) THEN
        RAISE EXCEPTION 'mapping changed across sessions';
    END IF;
END;
$$;

CREATE TEMP TABLE fk_checks (constraint_name text, missing bigint NOT NULL) ON COMMIT DROP;
CREATE TEMP TABLE archive_checks (mismatched bigint NOT NULL) ON COMMIT DROP;

DO $$
DECLARE
    t record;
    key_expr text;
    mismatched_count bigint;
BEGIN
    FOR t IN
        SELECT c.oid, c.relname
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
    LOOP
        SELECT string_agg(format('%L, to_jsonb(src.%I)', a.attname, a.attname), ', ' ORDER BY k.ord)
        INTO key_expr
        FROM pg_index i
        CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS k(attnum, ord)
        JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
        WHERE i.indrelid = t.oid AND i.indisprimary;
        EXECUTE format(
            'SELECT count(*) FROM public.%I src FULL JOIN '
            '(SELECT source_key, source_row FROM rehearsal.source_archive WHERE source_table = %L) archived '
            'ON archived.source_key = jsonb_build_object(%s) '
            'WHERE src IS NULL OR archived.source_key IS NULL OR archived.source_row IS DISTINCT FROM to_jsonb(src)',
            t.relname, t.relname, key_expr
        ) INTO mismatched_count;
        INSERT INTO archive_checks VALUES (mismatched_count);
    END LOOP;
    IF EXISTS (SELECT 1 FROM archive_checks WHERE mismatched > 0) THEN
        RAISE EXCEPTION 'source archive reconciliation failed';
    END IF;
END;
$$;

DO $$
DECLARE
    fk record;
    join_expr text;
    parent_key_expr text;
    child_nonnull_expr text;
    missing_count bigint;
BEGIN
    FOR fk IN
        SELECT con.oid, con.conname, child.relname AS child_name,
               parent.relname AS parent_name, parent.oid AS parent_oid
        FROM pg_constraint con
        JOIN pg_class child ON child.oid = con.conrelid
        JOIN pg_class parent ON parent.oid = con.confrelid
        JOIN pg_namespace cn ON cn.oid = child.relnamespace
        JOIN pg_namespace pn ON pn.oid = parent.relnamespace
        WHERE con.contype = 'f' AND cn.nspname = 'public' AND pn.nspname = 'public'
        ORDER BY con.conname
    LOOP
        SELECT string_agg(format('child.%I = parent.%I', ca.attname, pa.attname), ' AND ' ORDER BY keys.ord),
               string_agg(format('child.%I IS NOT NULL', ca.attname), ' AND ' ORDER BY keys.ord)
        INTO join_expr, child_nonnull_expr
        FROM pg_constraint con
        CROSS JOIN LATERAL unnest(con.conkey, con.confkey) WITH ORDINALITY AS keys(child_att, parent_att, ord)
        JOIN pg_attribute ca ON ca.attrelid = con.conrelid AND ca.attnum = keys.child_att
        JOIN pg_attribute pa ON pa.attrelid = con.confrelid AND pa.attnum = keys.parent_att
        WHERE con.oid = fk.oid;

        SELECT string_agg(format('%L, to_jsonb(parent.%I)', a.attname, a.attname), ', ' ORDER BY k.ord)
        INTO parent_key_expr
        FROM pg_index i
        CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS k(attnum, ord)
        JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
        WHERE i.indrelid = fk.parent_oid AND i.indisprimary;
        IF parent_key_expr IS NULL THEN RAISE EXCEPTION 'parent has no primary key'; END IF;

        EXECUTE format(
            'SELECT count(*) FROM public.%I child '
            'LEFT JOIN public.%I parent ON %s '
            'LEFT JOIN rehearsal.id_map mapping ON mapping.source_table = %L '
            'AND mapping.source_key = jsonb_build_object(%s) '
            'WHERE %s AND mapping.target_id IS NULL',
            fk.child_name, fk.parent_name, join_expr, fk.parent_name, parent_key_expr, child_nonnull_expr
        ) INTO missing_count;
        INSERT INTO fk_checks VALUES (fk.conname, missing_count);
    END LOOP;
    IF EXISTS (SELECT 1 FROM fk_checks WHERE missing > 0) THEN
        RAISE EXCEPTION 'foreign key mapping coverage incomplete';
    END IF;
END;
$$;

SELECT 'source_tables' AS metric, count(*) AS value
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r','p')
UNION ALL SELECT 'mapped_rows', count(*) FROM rehearsal.id_map
UNION ALL SELECT 'archived_rows', count(*) FROM rehearsal.source_archive
UNION ALL SELECT 'archive_rows_mismatched', coalesce(sum(mismatched),0) FROM archive_checks
UNION ALL SELECT 'foreign_key_constraints_checked', count(*) FROM fk_checks
UNION ALL SELECT 'unmapped_foreign_key_rows', coalesce(sum(missing),0) FROM fk_checks
UNION ALL SELECT 'mapping_rows_changed_after_retry', count(*) FROM (
    (SELECT * FROM first_pass EXCEPT SELECT * FROM rehearsal.id_map)
    UNION ALL (SELECT * FROM rehearsal.id_map EXCEPT SELECT * FROM first_pass)
) differences
UNION ALL SELECT 'mapping_rows_changed_since_first_session', count(*) FROM (
    (SELECT * FROM rehearsal.first_session_snapshot EXCEPT SELECT * FROM rehearsal.id_map)
    UNION ALL (SELECT * FROM rehearsal.id_map EXCEPT SELECT * FROM rehearsal.first_session_snapshot)
) session_differences;
COMMIT;
