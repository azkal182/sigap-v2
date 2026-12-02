-- V0 foundations. No role, permission, or scope is granted by this migration.
CREATE TABLE academic_dormitories (
    id uuid PRIMARY KEY,
    legacy_id text UNIQUE,
    name text NOT NULL,
    group_scope text NOT NULL CHECK (group_scope IN ('PUTRA', 'PUTRI')),
    UNIQUE (id, group_scope)
);
CREATE TABLE academic_tracks (
    id uuid PRIMARY KEY,
    legacy_id text UNIQUE,
    name text NOT NULL
);
CREATE TABLE academic_classes (
    id uuid PRIMARY KEY,
    legacy_id text UNIQUE,
    name text NOT NULL,
    dormitory_id uuid NOT NULL REFERENCES academic_dormitories(id) ON DELETE RESTRICT,
    track_id uuid NOT NULL REFERENCES academic_tracks(id) ON DELETE RESTRICT,
    UNIQUE (id, dormitory_id)
);
CREATE TABLE academic_students (
    id uuid PRIMARY KEY,
    legacy_id text UNIQUE,
    nis text NOT NULL UNIQUE,
    external_member_id text UNIQUE,
    name text NOT NULL,
    group_scope text NOT NULL CHECK (group_scope IN ('PUTRA', 'PUTRI')),
    status text NOT NULL CHECK (status IN ('ACTIVE', 'INACTIVE', 'TRANSFERRED', 'GRADUATED')),
    dormitory_id uuid,
    class_id uuid,
    CHECK (class_id IS NULL OR dormitory_id IS NOT NULL),
    FOREIGN KEY (dormitory_id, group_scope) REFERENCES academic_dormitories(id, group_scope) ON DELETE RESTRICT,
    FOREIGN KEY (class_id, dormitory_id) REFERENCES academic_classes(id, dormitory_id) ON DELETE RESTRICT
);
CREATE INDEX academic_students_scope_idx ON academic_students (group_scope, dormitory_id, name, id);

CREATE TABLE access_permissions (
    id uuid PRIMARY KEY,
    legacy_id text UNIQUE,
    resource text NOT NULL,
    action text NOT NULL,
    UNIQUE (resource, action)
);
CREATE TABLE access_role_permissions (
    role_id uuid NOT NULL REFERENCES identity_roles(id) ON DELETE RESTRICT,
    permission_id uuid NOT NULL REFERENCES access_permissions(id) ON DELETE RESTRICT,
    PRIMARY KEY (role_id, permission_id)
);
CREATE TABLE access_user_overrides (
    user_id uuid NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
    permission_id uuid NOT NULL REFERENCES access_permissions(id) ON DELETE RESTRICT,
    allow boolean NOT NULL,
    PRIMARY KEY (user_id, permission_id)
);
CREATE TABLE access_user_groups (
    user_id uuid NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
    group_scope text NOT NULL CHECK (group_scope IN ('PUTRA', 'PUTRI')),
    PRIMARY KEY (user_id, group_scope)
);
CREATE TABLE access_role_dormitories (
    role_id uuid NOT NULL REFERENCES identity_roles(id) ON DELETE RESTRICT,
    dormitory_id uuid NOT NULL REFERENCES academic_dormitories(id) ON DELETE RESTRICT,
    PRIMARY KEY (role_id, dormitory_id)
);
CREATE TABLE access_user_dormitories (
    user_id uuid NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
    dormitory_id uuid NOT NULL REFERENCES academic_dormitories(id) ON DELETE RESTRICT,
    PRIMARY KEY (user_id, dormitory_id)
);
