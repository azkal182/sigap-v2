#!/usr/bin/env python3
"""Create a one-time preview account in the dedicated local rewrite DB only."""
import os
from pathlib import Path
import secrets
import subprocess
import uuid
import bcrypt

root = Path(__file__).resolve().parents[2]
credentials = root / 'rewrite' / '.local-preview-credentials'
compose = ['docker', 'compose', '-f', str(root / 'rewrite' / 'compose.yaml'), '--project-directory', str(root / 'rewrite')]
container = subprocess.check_output(compose + ['ps', '-q', 'db-rewrite'], text=True).strip()
if not container:
    raise SystemExit('Dedicated rewrite database is not running.')
def inspect(template):
    return subprocess.check_output(['docker', 'inspect', '-f', template, container], text=True).strip()
if inspect('{{ index .Config.Labels "com.docker.compose.project" }}') != 'sigap-rewrite-local' or inspect('{{ index .Config.Labels "com.docker.compose.service" }}') != 'db-rewrite':
    raise SystemExit('Unexpected database container.')
port = subprocess.check_output(['docker', 'port', container, '5432/tcp'], text=True).strip()
if port != '127.0.0.1:55432':
    raise SystemExit('Unexpected database port.')
role_id, user_id, request_id = (str(uuid.uuid4()) for _ in range(3))
username = 'local_preview_' + secrets.token_hex(5)
password = secrets.token_urlsafe(32)
password_hash = bcrypt.hashpw(password.encode(), bcrypt.gensalt(rounds=12)).decode()
# Values are generated exclusively from known safe alphabets; no user input is interpolated.
role_name = 'LOCAL_PREVIEW_' + secrets.token_hex(5).upper()
sql = f"""
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'sigap_rewrite_dev' OR NOT EXISTS(SELECT 1 FROM local_migration_batches WHERE scope='A0,V0,V0a') OR EXISTS(SELECT 1 FROM identity_users WHERE enabled OR legacy_id IS NULL) OR NOT EXISTS(SELECT 1 FROM access_permissions WHERE resource='student' AND action='view') THEN RAISE EXCEPTION 'Unexpected target state'; END IF;
END $$;
INSERT INTO identity_roles(id,name) VALUES('{role_id}','{role_name}');
INSERT INTO identity_users(id,username,display_name,password_hash,enabled,role_id) VALUES('{user_id}','{username}','Local preview','{password_hash}',true,'{role_id}');
INSERT INTO access_role_permissions(role_id,permission_id) SELECT '{role_id}',id FROM access_permissions;
INSERT INTO access_role_dormitories(role_id,dormitory_id) SELECT '{role_id}',id FROM academic_dormitories;
INSERT INTO access_user_groups(user_id,group_scope) VALUES('{user_id}','PUTRA'),('{user_id}','PUTRI');
INSERT INTO access_admin_audit_events(id,actor_id,request_id,action,target_id,details,outcome) VALUES(gen_random_uuid(),'{user_id}','{request_id}','user.create','{user_id}',jsonb_build_object('localPreviewBootstrap',true),'success');
COMMIT;
"""
fd = os.open(credentials, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
try:
    with os.fdopen(fd, 'w') as file:
        file.write(f'Username: {username}\nPassword: {password}\n')
    process = subprocess.run(['docker', 'exec', '-i', container, 'psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-U', 'sigap_rewrite_dev', '-d', 'sigap_rewrite_dev'], input=sql, text=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if process.returncode:
        raise RuntimeError('Preview bootstrap failed; database transaction rolled back.')
except BaseException:
    credentials.unlink(missing_ok=True)
    raise
print('Local preview account created. Credentials are stored in rewrite/.local-preview-credentials (owner-only).')
