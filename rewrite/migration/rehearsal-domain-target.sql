\set ON_ERROR_STOP on
-- Disposable rehearsal only. These tables are NOT the application schema.
BEGIN;
SET LOCAL client_min_messages = warning;
CREATE SCHEMA IF NOT EXISTS rehearsal_target;

CREATE OR REPLACE FUNCTION rehearsal_target.uuid_for(source_table_name text, source_id text)
RETURNS uuid LANGUAGE sql STABLE RETURNS NULL ON NULL INPUT AS $$
    SELECT target_id FROM rehearsal.id_map
    WHERE source_table = source_table_name AND source_key = jsonb_build_object('id', source_id)
$$;

CREATE TABLE IF NOT EXISTS rehearsal_target.students (
    id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE,
    nis text NOT NULL, member_id text, name text NOT NULL, gender text, status text
);
CREATE TABLE IF NOT EXISTS rehearsal_target.activity_periods (
    id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE, name text NOT NULL,
    starts_at timestamp, ends_at timestamp, is_active boolean NOT NULL,
    survey_template jsonb NOT NULL, created_at timestamp NOT NULL, updated_at timestamp NOT NULL
);
CREATE TABLE IF NOT EXISTS rehearsal_target.survey_responses (
    id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE,
    period_id uuid NOT NULL REFERENCES rehearsal_target.activity_periods(id),
    student_id uuid REFERENCES rehearsal_target.students(id),
    answers jsonb NOT NULL, avg_score double precision, nps integer,
    created_at timestamp NOT NULL, updated_at timestamp NOT NULL
);
CREATE TABLE IF NOT EXISTS rehearsal_target.dauroh_videos (
    id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE,
    period_id uuid NOT NULL REFERENCES rehearsal_target.activity_periods(id),
    student_id uuid NOT NULL REFERENCES rehearsal_target.students(id),
    video_type text NOT NULL, sequence integer NOT NULL,
    drive_file_id text NOT NULL, drive_url text NOT NULL, file_name text NOT NULL,
    file_size integer, mime_type text, created_at timestamp NOT NULL, updated_at timestamp NOT NULL
);
CREATE TABLE IF NOT EXISTS rehearsal_target.leadership_groups (
    id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE, name text NOT NULL, description text
);
CREATE TABLE IF NOT EXISTS rehearsal_target.leadership_terms (
    id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE, name text NOT NULL,
    start_date timestamp NOT NULL, end_date timestamp NOT NULL
);
CREATE TABLE IF NOT EXISTS rehearsal_target.leadership_assignments (
    id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE,
    student_id uuid NOT NULL REFERENCES rehearsal_target.students(id),
    group_id uuid NOT NULL REFERENCES rehearsal_target.leadership_groups(id),
    term_id uuid NOT NULL REFERENCES rehearsal_target.leadership_terms(id),
    role text NOT NULL, notes text, created_at timestamp NOT NULL
);
CREATE TABLE IF NOT EXISTS rehearsal_target.tracks (
    id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE, name text NOT NULL,
    target_days integer NOT NULL, level integer, created_at timestamp NOT NULL, updated_at timestamp NOT NULL
);
CREATE TABLE IF NOT EXISTS rehearsal_target.subjects (
    id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE, name text NOT NULL,
    track_id uuid NOT NULL REFERENCES rehearsal_target.tracks(id), created_at timestamp NOT NULL, updated_at timestamp NOT NULL
);
-- Invalid historical intervals are intentionally preserved in this test only.
CREATE TABLE IF NOT EXISTS rehearsal_target.sks_versions (
    id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE, name text NOT NULL,
    track_id uuid REFERENCES rehearsal_target.tracks(id), passing_grade integer, logical_key text,
    valid_from timestamp NOT NULL, valid_to timestamp, deleted_at timestamp
);
CREATE TABLE IF NOT EXISTS rehearsal_target.exam_registrations (
    id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE,
    student_id uuid NOT NULL REFERENCES rehearsal_target.students(id),
    sks_version_id uuid NOT NULL REFERENCES rehearsal_target.sks_versions(id),
    subject_id uuid REFERENCES rehearsal_target.subjects(id), scheduled_at timestamp, status text NOT NULL,
    created_at timestamp NOT NULL
);
CREATE TABLE IF NOT EXISTS rehearsal_target.exam_results (
    id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE,
    registration_id uuid NOT NULL UNIQUE REFERENCES rehearsal_target.exam_registrations(id),
    score double precision NOT NULL, passed boolean NOT NULL, attempt_number integer NOT NULL,
    created_at timestamp NOT NULL
);

INSERT INTO rehearsal_target.students
SELECT rehearsal_target.uuid_for('Student',id), id, nis, id_anggota, name, gender::text, status::text
FROM public."Student" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.activity_periods
SELECT rehearsal_target.uuid_for('Period',id), id, name, "startsAt", "endsAt", "isActive",
       template, "createdAt", "updatedAt"
FROM public."Period" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.survey_responses
SELECT rehearsal_target.uuid_for('Response',id), id,
       rehearsal_target.uuid_for('Period',"periodId"), rehearsal_target.uuid_for('Student',"studentId"),
       answers, "avgScore", nps, "createdAt", "updatedAt"
FROM public."Response" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.dauroh_videos
SELECT rehearsal_target.uuid_for('DaurohVideo',id), id,
       rehearsal_target.uuid_for('Period',"periodId"), rehearsal_target.uuid_for('Student',"studentId"),
       "videoType"::text, sequence, "driveFileId", "driveUrl", "fileName", "fileSize", "mimeType", "createdAt", "updatedAt"
FROM public."DaurohVideo" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.leadership_groups
SELECT rehearsal_target.uuid_for('Leadership',id), id, name, description
FROM public."Leadership" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.leadership_terms
SELECT rehearsal_target.uuid_for('TermLeadership',id), id, name, "startDate", "endDate"
FROM public."TermLeadership" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.leadership_assignments
SELECT rehearsal_target.uuid_for('PositionHistoryLeadership',id), id,
       rehearsal_target.uuid_for('Student',"studentId"), rehearsal_target.uuid_for('Leadership',"leadershipId"),
       rehearsal_target.uuid_for('TermLeadership',"termLeadershipId"), role::text, notes, "createdAt"
FROM public."PositionHistoryLeadership" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.tracks
SELECT rehearsal_target.uuid_for('Track',id),id,name,"targetDays",level,"createdAt","updatedAt"
FROM public."Track" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.subjects
SELECT rehearsal_target.uuid_for('Subject',id),id,name,rehearsal_target.uuid_for('Track',"trackId"),"createdAt","updatedAt"
FROM public."Subject" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.sks_versions
SELECT rehearsal_target.uuid_for('Sks',id),id,name,rehearsal_target.uuid_for('Track',"trackId"),"passingGrade","sksKey","validFrom","validTo","deletedAt"
FROM public."Sks" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.exam_registrations
SELECT rehearsal_target.uuid_for('TestRegistration',id),id,rehearsal_target.uuid_for('Student',"studentId"),
       rehearsal_target.uuid_for('Sks',"sksId"),rehearsal_target.uuid_for('Subject',"subjectId"),"scheduledAt",status::text,"createdAt"
FROM public."TestRegistration" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.exam_results
SELECT rehearsal_target.uuid_for('Test',id),id,rehearsal_target.uuid_for('TestRegistration',"registrationId"),
       score,passed,"attemptNumber","createdAt"
FROM public."Test" ON CONFLICT (legacy_id) DO NOTHING;

CREATE TEMP TABLE target_checks (domain text NOT NULL, mismatches bigint NOT NULL) ON COMMIT DROP;
INSERT INTO target_checks
SELECT 'students',count(*) FROM public."Student" s FULL JOIN rehearsal_target.students t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.nis,t.member_id,t.name,t.gender,t.status)
  IS DISTINCT FROM ROW(rehearsal_target.uuid_for('Student',s.id),s.nis,s.id_anggota,s.name,s.gender::text,s.status::text)
UNION ALL
SELECT 'activity_periods',count(*) FROM public."Period" s FULL JOIN rehearsal_target.activity_periods t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.name,t.starts_at,t.ends_at,t.is_active,t.survey_template,t.created_at,t.updated_at)
  IS DISTINCT FROM ROW(rehearsal_target.uuid_for('Period',s.id),s.name,s."startsAt",s."endsAt",s."isActive",s.template,s."createdAt",s."updatedAt")
UNION ALL
SELECT 'survey_responses',count(*) FROM public."Response" s FULL JOIN rehearsal_target.survey_responses t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.period_id,t.student_id,t.answers,t.avg_score,t.nps,t.created_at,t.updated_at)
  IS DISTINCT FROM ROW(rehearsal_target.uuid_for('Response',s.id),rehearsal_target.uuid_for('Period',s."periodId"),rehearsal_target.uuid_for('Student',s."studentId"),s.answers,s."avgScore",s.nps,s."createdAt",s."updatedAt")
UNION ALL
SELECT 'dauroh_videos',count(*) FROM public."DaurohVideo" s FULL JOIN rehearsal_target.dauroh_videos t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.period_id,t.student_id,t.video_type,t.sequence,t.drive_file_id,t.drive_url,t.file_name,t.file_size,t.mime_type,t.created_at,t.updated_at)
  IS DISTINCT FROM ROW(rehearsal_target.uuid_for('DaurohVideo',s.id),rehearsal_target.uuid_for('Period',s."periodId"),rehearsal_target.uuid_for('Student',s."studentId"),s."videoType"::text,s.sequence,s."driveFileId",s."driveUrl",s."fileName",s."fileSize",s."mimeType",s."createdAt",s."updatedAt")
UNION ALL
SELECT 'leadership_groups',count(*) FROM public."Leadership" s FULL JOIN rehearsal_target.leadership_groups t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.name,t.description)
  IS DISTINCT FROM ROW(rehearsal_target.uuid_for('Leadership',s.id),s.name,s.description)
UNION ALL
SELECT 'leadership_terms',count(*) FROM public."TermLeadership" s FULL JOIN rehearsal_target.leadership_terms t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.name,t.start_date,t.end_date)
  IS DISTINCT FROM ROW(rehearsal_target.uuid_for('TermLeadership',s.id),s.name,s."startDate",s."endDate")
UNION ALL
SELECT 'leadership_assignments',count(*) FROM public."PositionHistoryLeadership" s FULL JOIN rehearsal_target.leadership_assignments t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.student_id,t.group_id,t.term_id,t.role,t.notes,t.created_at)
  IS DISTINCT FROM ROW(rehearsal_target.uuid_for('PositionHistoryLeadership',s.id),rehearsal_target.uuid_for('Student',s."studentId"),rehearsal_target.uuid_for('Leadership',s."leadershipId"),rehearsal_target.uuid_for('TermLeadership',s."termLeadershipId"),s.role::text,s.notes,s."createdAt")
UNION ALL
SELECT 'tracks',count(*) FROM public."Track" s FULL JOIN rehearsal_target.tracks t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.name,t.target_days,t.level,t.created_at,t.updated_at)
  IS DISTINCT FROM ROW(rehearsal_target.uuid_for('Track',s.id),s.name,s."targetDays",s.level,s."createdAt",s."updatedAt")
UNION ALL
SELECT 'subjects',count(*) FROM public."Subject" s FULL JOIN rehearsal_target.subjects t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.name,t.track_id,t.created_at,t.updated_at)
  IS DISTINCT FROM ROW(rehearsal_target.uuid_for('Subject',s.id),s.name,rehearsal_target.uuid_for('Track',s."trackId"),s."createdAt",s."updatedAt")
UNION ALL
SELECT 'sks_versions',count(*) FROM public."Sks" s FULL JOIN rehearsal_target.sks_versions t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.name,t.track_id,t.passing_grade,t.logical_key,t.valid_from,t.valid_to,t.deleted_at)
  IS DISTINCT FROM ROW(rehearsal_target.uuid_for('Sks',s.id),s.name,rehearsal_target.uuid_for('Track',s."trackId"),s."passingGrade",s."sksKey",s."validFrom",s."validTo",s."deletedAt")
UNION ALL
SELECT 'exam_registrations',count(*) FROM public."TestRegistration" s FULL JOIN rehearsal_target.exam_registrations t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.student_id,t.sks_version_id,t.subject_id,t.scheduled_at,t.status,t.created_at)
  IS DISTINCT FROM ROW(rehearsal_target.uuid_for('TestRegistration',s.id),rehearsal_target.uuid_for('Student',s."studentId"),rehearsal_target.uuid_for('Sks',s."sksId"),rehearsal_target.uuid_for('Subject',s."subjectId"),s."scheduledAt",s.status::text,s."createdAt")
UNION ALL
SELECT 'exam_results',count(*) FROM public."Test" s FULL JOIN rehearsal_target.exam_results t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.registration_id,t.score,t.passed,t.attempt_number,t.created_at)
  IS DISTINCT FROM ROW(rehearsal_target.uuid_for('Test',s.id),rehearsal_target.uuid_for('TestRegistration',s."registrationId"),s.score,s.passed,s."attemptNumber",s."createdAt");

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM target_checks WHERE mismatches <> 0) THEN
        RAISE EXCEPTION 'target reconciliation failed';
    END IF;
END;
$$;
SELECT 'target_'||domain||'_mismatches', mismatches FROM target_checks ORDER BY domain;
SELECT 'target_students',count(*) FROM rehearsal_target.students
UNION ALL SELECT 'target_activity_periods',count(*) FROM rehearsal_target.activity_periods
UNION ALL SELECT 'target_survey_responses',count(*) FROM rehearsal_target.survey_responses
UNION ALL SELECT 'target_dauroh_videos',count(*) FROM rehearsal_target.dauroh_videos
UNION ALL SELECT 'target_leadership_groups',count(*) FROM rehearsal_target.leadership_groups
UNION ALL SELECT 'target_leadership_terms',count(*) FROM rehearsal_target.leadership_terms
UNION ALL SELECT 'target_leadership_assignments',count(*) FROM rehearsal_target.leadership_assignments
UNION ALL SELECT 'target_tracks',count(*) FROM rehearsal_target.tracks
UNION ALL SELECT 'target_subjects',count(*) FROM rehearsal_target.subjects
UNION ALL SELECT 'target_sks_versions',count(*) FROM rehearsal_target.sks_versions
UNION ALL SELECT 'target_sks_inverted_intervals',count(*) FROM rehearsal_target.sks_versions WHERE valid_to < valid_from
UNION ALL SELECT 'target_exam_registrations',count(*) FROM rehearsal_target.exam_registrations
UNION ALL SELECT 'target_exam_registrations_null_subject',count(*) FROM rehearsal_target.exam_registrations WHERE subject_id IS NULL
UNION ALL SELECT 'target_exam_results',count(*) FROM rehearsal_target.exam_results
UNION ALL SELECT 'target_exam_results_attempt_two',count(*) FROM rehearsal_target.exam_results WHERE attempt_number=2;
COMMIT;
