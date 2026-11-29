\set ON_ERROR_STOP on
-- Disposable rehearsal database only. This is an archive, not domain migration.
BEGIN;
SET LOCAL client_min_messages = warning;
CREATE TABLE IF NOT EXISTS rehearsal_target.remaining_archive (
    source_table text NOT NULL,
    source_key jsonb NOT NULL,
    id uuid NOT NULL UNIQUE REFERENCES rehearsal.id_map(target_id),
    PRIMARY KEY (source_table, source_key),
    FOREIGN KEY (source_table, source_key) REFERENCES rehearsal.source_archive(source_table, source_key)
);
CREATE TABLE IF NOT EXISTS rehearsal_target.remaining_links (
    source_table text NOT NULL,
    source_id uuid NOT NULL REFERENCES rehearsal_target.remaining_archive(id),
    constraint_name text NOT NULL,
    parent_id uuid NOT NULL REFERENCES rehearsal.id_map(target_id),
    PRIMARY KEY(source_table, source_id, constraint_name)
);
CREATE TEMP TABLE wanted_tables (table_name text PRIMARY KEY) ON COMMIT DROP;
INSERT INTO wanted_tables VALUES ('FormalClass'),('DormitoryRoom'),('SubstitutionBatch'),
 ('ScheduleSubstitution'),('SubstituteTeacherAttendance'),('Province'),('Regency'),
 ('District'),('Village'),('Recipient'),('shadow_events'),('Holiday');

DO $$
BEGIN
    IF (SELECT count(*) FROM wanted_tables w JOIN pg_class c ON c.relname=w.table_name
        JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r') <> 12 THEN
        RAISE EXCEPTION 'required source tables not found';
    END IF;
END $$;
INSERT INTO rehearsal_target.remaining_archive (source_table,source_key,id)
SELECT a.source_table,a.source_key,m.target_id
FROM rehearsal.source_archive a
JOIN wanted_tables w ON w.table_name=a.source_table
JOIN rehearsal.id_map m ON m.source_table=a.source_table AND m.source_key=a.source_key
ON CONFLICT (source_table,source_key) DO NOTHING;

CREATE TEMP TABLE expected_links (
    source_table text NOT NULL, source_id uuid NOT NULL,
    constraint_name text NOT NULL, parent_id uuid NOT NULL,
    PRIMARY KEY(source_table,source_id,constraint_name)
) ON COMMIT DROP;
DO $$
DECLARE
    fk record;
    parent_join text;
    child_key text;
    parent_key text;
    nonnull_filter text;
BEGIN
    FOR fk IN
        SELECT c.oid,c.conname,child.oid AS child_oid, child.relname AS child_name,
               parent.oid AS parent_oid,parent.relname AS parent_name
        FROM pg_constraint c
        JOIN pg_class child ON child.oid=c.conrelid
        JOIN pg_namespace child_ns ON child_ns.oid=child.relnamespace
        JOIN pg_class parent ON parent.oid=c.confrelid
        JOIN pg_namespace parent_ns ON parent_ns.oid=parent.relnamespace
        JOIN wanted_tables w ON w.table_name=child.relname
        WHERE c.contype='f' AND child_ns.nspname='public' AND parent_ns.nspname='public'
    LOOP
        SELECT string_agg(format('child.%I=parent.%I',ca.attname,pa.attname),' AND ' ORDER BY k.ord),
               string_agg(format('child.%I IS NOT NULL',ca.attname),' AND ' ORDER BY k.ord)
        INTO parent_join,nonnull_filter
        FROM pg_constraint c
        CROSS JOIN LATERAL unnest(c.conkey,c.confkey) WITH ORDINALITY k(child_att,parent_att,ord)
        JOIN pg_attribute ca ON ca.attrelid=c.conrelid AND ca.attnum=k.child_att
        JOIN pg_attribute pa ON pa.attrelid=c.confrelid AND pa.attnum=k.parent_att
        WHERE c.oid=fk.oid;
        SELECT string_agg(format('%L,to_jsonb(child.%I)',a.attname,a.attname),',' ORDER BY k.ord)
        INTO child_key FROM pg_index i
        CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY k(attnum,ord)
        JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.attnum
        WHERE i.indrelid=fk.child_oid AND i.indisprimary;
        SELECT string_agg(format('%L,to_jsonb(parent.%I)',a.attname,a.attname),',' ORDER BY k.ord)
        INTO parent_key FROM pg_index i
        CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY k(attnum,ord)
        JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.attnum
        WHERE i.indrelid=fk.parent_oid AND i.indisprimary;
        IF child_key IS NULL OR parent_key IS NULL THEN RAISE EXCEPTION 'missing source primary key'; END IF;
        EXECUTE format(
          'INSERT INTO expected_links '
          'SELECT %L,cm.target_id,%L,pm.target_id FROM public.%I child '
          'JOIN public.%I parent ON %s '
          'JOIN rehearsal.id_map cm ON cm.source_table=%L AND cm.source_key=jsonb_build_object(%s) '
          'JOIN rehearsal.id_map pm ON pm.source_table=%L AND pm.source_key=jsonb_build_object(%s) '
          'WHERE %s',
          fk.child_name,fk.conname,fk.child_name,fk.parent_name,parent_join,
          fk.child_name,child_key,fk.parent_name,parent_key,nonnull_filter
        );
    END LOOP;
END $$;
INSERT INTO rehearsal_target.remaining_links SELECT * FROM expected_links ON CONFLICT DO NOTHING;

DO $$
BEGIN
    IF EXISTS (
       (SELECT a.source_table,a.source_key,m.target_id FROM rehearsal.source_archive a
        JOIN wanted_tables w ON w.table_name=a.source_table
        JOIN rehearsal.id_map m ON m.source_table=a.source_table AND m.source_key=a.source_key
        EXCEPT SELECT source_table,source_key,id FROM rehearsal_target.remaining_archive)
       UNION ALL
       (SELECT source_table,source_key,id FROM rehearsal_target.remaining_archive
        EXCEPT SELECT a.source_table,a.source_key,m.target_id FROM rehearsal.source_archive a
        JOIN wanted_tables w ON w.table_name=a.source_table
        JOIN rehearsal.id_map m ON m.source_table=a.source_table AND m.source_key=a.source_key)
    ) THEN RAISE EXCEPTION 'remaining archive reconciliation failed'; END IF;
    IF EXISTS (
       (SELECT * FROM expected_links EXCEPT SELECT * FROM rehearsal_target.remaining_links)
       UNION ALL (SELECT * FROM rehearsal_target.remaining_links EXCEPT SELECT * FROM expected_links)
    ) THEN RAISE EXCEPTION 'remaining reference reconciliation failed'; END IF;
END $$;
SELECT 'remaining_source_tables',count(*) FROM wanted_tables
UNION ALL SELECT 'remaining_archive_rows',count(*) FROM rehearsal_target.remaining_archive
UNION ALL SELECT 'remaining_reference_links',count(*) FROM rehearsal_target.remaining_links
UNION ALL SELECT 'remaining_archive_mismatches',count(*) FROM (
 (SELECT a.source_table,a.source_key,m.target_id FROM rehearsal.source_archive a
  JOIN wanted_tables w ON w.table_name=a.source_table
  JOIN rehearsal.id_map m ON m.source_table=a.source_table AND m.source_key=a.source_key
  EXCEPT SELECT source_table,source_key,id FROM rehearsal_target.remaining_archive)
 UNION ALL
 (SELECT source_table,source_key,id FROM rehearsal_target.remaining_archive
  EXCEPT SELECT a.source_table,a.source_key,m.target_id FROM rehearsal.source_archive a
  JOIN wanted_tables w ON w.table_name=a.source_table
  JOIN rehearsal.id_map m ON m.source_table=a.source_table AND m.source_key=a.source_key)
) differences
UNION ALL SELECT 'remaining_reference_mismatches',count(*) FROM (
 (SELECT * FROM expected_links EXCEPT SELECT * FROM rehearsal_target.remaining_links)
 UNION ALL (SELECT * FROM rehearsal_target.remaining_links EXCEPT SELECT * FROM expected_links)
) differences;
SELECT 'remaining_rows_'||table_name, count(a.id) FROM wanted_tables w
LEFT JOIN rehearsal_target.remaining_archive a ON a.source_table=w.table_name GROUP BY table_name ORDER BY table_name;
COMMIT;
