#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-a0.XXXXXX")
cid=''; pid=''
cleanup() {
  if [ -n "$pid" ]; then kill "$pid" >/dev/null 2>&1 || true; wait "$pid" 2>/dev/null || true; fi
  if [ -n "$cid" ]; then docker rm -f "$cid" >/dev/null 2>&1 || true; fi
  rm -rf -- "$work"
}
trap cleanup EXIT
cid=$(docker run -d --rm -p 127.0.0.1::5432 --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=128m -e POSTGRES_USER=sigap_test -e POSTGRES_PASSWORD=synthetic_test_only -e POSTGRES_DB=sigap_test postgres:17-alpine)
ready=0
for _ in $(seq 1 60); do if docker exec "$cid" pg_isready -U sigap_test -d sigap_test >/dev/null 2>&1; then ready=1; break; fi; sleep 1; done
[ "$ready" = 1 ]
addr=$(docker port "$cid" 5432/tcp)
case "$addr" in 127.0.0.1:*) ;; *) exit 1 ;; esac
port=$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1]);s.close()')
(cd "$root/backend" && cargo build --offline --locked >"$work/build.log" 2>&1)
target=$(cd "$root/backend" && cargo metadata --offline --no-deps --format-version 1 | python3 -c 'import json,sys;print(json.load(sys.stdin)["target_directory"])')
export SIGAP_ENV=test SIGAP_BIND_ADDRESS="127.0.0.1:$port" SIGAP_WEB_ORIGIN=http://127.0.0.1:5173
export SIGAP_METRICS_TOKEN=synthetic_token_12345678901234567890
export SIGAP_DATABASE_URL="postgres://sigap_test:synthetic_test_only@$addr/sigap_test"
"$target/debug/sigap-backend" migrate >"$work/migrate.log" 2>&1
docker exec "$cid" psql -U sigap_test -d sigap_test -v ON_ERROR_STOP=1 -c "CREATE SCHEMA legacy_import; CREATE TABLE legacy_import.\"Role\" (id text PRIMARY KEY, name text NOT NULL, \"canEdit\" boolean); INSERT INTO legacy_import.\"Role\" VALUES ('role-1','Synthetic Role',true); CREATE TABLE legacy_import.\"User\" (id text PRIMARY KEY, \"roleId\" text NOT NULL, username text NOT NULL, name text NOT NULL, password text NOT NULL, \"mustChangeCredentials\" boolean NOT NULL); INSERT INTO legacy_import.\"User\" VALUES ('legacy-1','role-1','Clash','Synthetic A','synthetic-hash-a',false),('legacy-2','role-1','clash','Synthetic B','synthetic-hash-b',true)" >/dev/null
for _ in 1 2; do docker exec -i "$cid" psql -U sigap_test -d sigap_test < "$root/migration/a0-stage-users.sql" >"$work/import.log" 2>&1; done
count=$(docker exec "$cid" psql -U sigap_test -d sigap_test -tAc "SELECT count(*) FROM identity_users u JOIN identity_roles r ON r.id = u.role_id WHERE u.legacy_id IN ('legacy-1','legacy-2') AND NOT u.enabled AND r.legacy_id = 'role-1'")
[ "$count" = 2 ]
if docker exec "$cid" psql -U sigap_test -d sigap_test -v ON_ERROR_STOP=1 -c "UPDATE identity_users SET enabled=true WHERE legacy_id='legacy-1'" >"$work/collision.log" 2>&1; then printf 'Ambiguous account activation was accepted.\n' >&2; exit 1; fi
python3 - "$cid" <<'PY'
import subprocess, sys, time
psql = ['docker','exec',sys.argv[1],'psql','-U','sigap_test','-d','sigap_test','-v','ON_ERROR_STOP=1','-c']
first = "BEGIN; INSERT INTO identity_users (id, username, display_name, password_hash, enabled) VALUES ('00000000-0000-4000-8000-000000000011','Concurrent','Synthetic','x',true); SELECT pg_sleep(1); COMMIT"
second = "INSERT INTO identity_users (id, username, display_name, password_hash, enabled) VALUES ('00000000-0000-4000-8000-000000000012','concurrent','Synthetic','x',false)"
proc = subprocess.Popen(psql+[first], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
time.sleep(0.3)
res = subprocess.run(psql+[second], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
_, err = proc.communicate(timeout=10)
assert proc.returncode == 0, err.decode()
assert res.returncode != 0, 'concurrent conflicting account was accepted'
PY
docker exec "$cid" psql -U sigap_test -d sigap_test -c "UPDATE legacy_import.\"User\" SET name = 'changed' WHERE id = 'legacy-1'" >/dev/null
if docker exec -i "$cid" psql -U sigap_test -d sigap_test < "$root/migration/a0-stage-users.sql" >"$work/import-failure.log" 2>&1; then printf 'Changed legacy source was accepted.\n' >&2; exit 1; fi
docker exec "$cid" psql -U sigap_test -d sigap_test -v ON_ERROR_STOP=1 -c "INSERT INTO identity_users(id,username,display_name,password_hash,enabled,must_change_credentials) VALUES ('00000000-0000-4000-8000-000000000001','synthetic-user','Synthetic User','\$2b\$04\$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',true,false),('00000000-0000-4000-8000-000000000002','disabled-user','Synthetic Disabled','\$2b\$04\$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',false,false),('00000000-0000-4000-8000-000000000003','change-user','Synthetic Change','\$2b\$04\$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',true,true)" >/dev/null
docker exec "$cid" psql -U sigap_test -d sigap_test -c "UPDATE identity_users SET role_id = (SELECT id FROM identity_roles WHERE legacy_id = 'role-1') WHERE username = 'synthetic-user'" >/dev/null
docker exec "$cid" psql -U sigap_test -d sigap_test -v ON_ERROR_STOP=1 -c "INSERT INTO identity_roles (id,name) VALUES ('00000000-0000-4000-8000-000000000101','PENGAJAR'),('00000000-0000-4000-8000-000000000102','ADMIN'),('00000000-0000-4000-8000-000000000103','KEAMANAN'),('00000000-0000-4000-8000-000000000104','UKS'); INSERT INTO identity_users (id,username,display_name,password_hash,enabled,must_change_credentials,role_id) SELECT gen_random_uuid(), lower(name) || '-role-user', 'Synthetic', '\$2b\$04\$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2', true, true, id FROM identity_roles WHERE name IN ('PENGAJAR','ADMIN','KEAMANAN','UKS')" >/dev/null
"$target/debug/sigap-backend" >"$work/out" 2>"$work/log" & pid=$!
live=0
for _ in $(seq 1 60); do if curl -fsS "http://127.0.0.1:$port/health/live" -o /dev/null 2>/dev/null; then live=1; break; fi; if ! kill -0 "$pid" 2>/dev/null; then cat "$work/log" >&2; exit 1; fi; sleep 1; done
[ "$live" = 1 ]
python3 - "$port" "$cid" <<'PY'
import json, subprocess, sys, urllib.request, urllib.error
base = 'http://127.0.0.1:' + sys.argv[1] + '/api/v1/auth/'
origin = 'http://127.0.0.1:5173'
def call(path, method='GET', body=None, headers=None):
    h = {'Origin': origin, **(headers or {})}
    if body is not None:
        body = json.dumps(body).encode(); h['Content-Type'] = 'application/json'
    req = urllib.request.Request(base+path, data=body, headers=h, method=method)
    try: res = urllib.request.urlopen(req, timeout=5)
    except urllib.error.HTTPError as err: res = err
    return res.status, res.headers, json.load(res)
assert call('me')[0] == 401
assert call('login','POST',{'username':'disabled-user','password':'synthetic-only-password'})[0] == 401
assert call('login','POST',{'username':'synthetic-user','password':'wrong'})[0] == 401
assert call('login','POST',{'username':'synthetic-user','password':'synthetic-only-password'},{'Origin':'http://evil.invalid'})[0] == 403
subprocess.run(['docker','exec',sys.argv[2],'psql','-U','sigap_test','-d','sigap_test','-v','ON_ERROR_STOP=1','-c',"CREATE FUNCTION reject_login_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit failure'; END $$; CREATE TRIGGER reject_login_audit BEFORE INSERT ON identity_audit_events FOR EACH ROW WHEN (NEW.action = 'login' AND NEW.outcome = 'success') EXECUTE FUNCTION reject_login_audit()"],check=True,stdout=subprocess.DEVNULL)
assert call('login','POST',{'username':'synthetic-user','password':'synthetic-only-password'})[0] == 503
sessions = subprocess.check_output(['docker','exec',sys.argv[2],'psql','-U','sigap_test','-d','sigap_test','-tAc','SELECT count(*) FROM identity_sessions'],text=True).strip()
assert sessions == '0'
subprocess.run(['docker','exec',sys.argv[2],'psql','-U','sigap_test','-d','sigap_test','-v','ON_ERROR_STOP=1','-c','DROP TRIGGER reject_login_audit ON identity_audit_events; DROP FUNCTION reject_login_audit()'],check=True,stdout=subprocess.DEVNULL)
status, headers, payload = call('login','POST',{'username':'synthetic-user','password':'synthetic-only-password'})
assert status == 200 and payload['data']['user']['username'] == 'synthetic-user'
assert payload['data']['user']['role']['name'] == 'Synthetic Role'
cookie = headers['Set-Cookie']; assert 'HttpOnly' in cookie and 'SameSite=Strict' in cookie
cookie = cookie.split(';')[0]; csrf = payload['data']['csrfToken']
assert call('me',headers={'Cookie':cookie})[0] == 200
subprocess.run(['docker','exec',sys.argv[2],'psql','-U','sigap_test','-d','sigap_test','-c',"UPDATE identity_sessions SET created_at=now()-interval '2 hours', expires_at=now()-interval '1 hour' WHERE revoked_at IS NULL"],check=True,stdout=subprocess.DEVNULL)
assert call('me',headers={'Cookie':cookie})[0] == 401
status, headers, payload = call('login','POST',{'username':'synthetic-user','password':'synthetic-only-password'})
assert status == 200
cookie = headers['Set-Cookie'].split(';')[0]; csrf = payload['data']['csrfToken']
assert call('logout','POST',headers={'Cookie':cookie})[0] == 403
subprocess.run(['docker','exec',sys.argv[2],'psql','-U','sigap_test','-d','sigap_test','-v','ON_ERROR_STOP=1','-c',"CREATE FUNCTION reject_logout_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit failure'; END $$; CREATE TRIGGER reject_logout_audit BEFORE INSERT ON identity_audit_events FOR EACH ROW WHEN (NEW.action = 'logout') EXECUTE FUNCTION reject_logout_audit()"],check=True,stdout=subprocess.DEVNULL)
assert call('logout','POST',headers={'Cookie':cookie,'X-CSRF-Token':csrf})[0] == 503
assert call('me',headers={'Cookie':cookie})[0] == 200
subprocess.run(['docker','exec',sys.argv[2],'psql','-U','sigap_test','-d','sigap_test','-v','ON_ERROR_STOP=1','-c','DROP TRIGGER reject_logout_audit ON identity_audit_events; DROP FUNCTION reject_logout_audit()'],check=True,stdout=subprocess.DEVNULL)
assert call('logout','POST',headers={'Cookie':cookie,'X-CSRF-Token':csrf})[0] == 200
assert call('me',headers={'Cookie':cookie})[0] == 401
for _ in range(6):
    assert call('login','POST',{'username':'synthetic-user','password':'wrong'})[0] == 401
assert call('login','POST',{'username':'synthetic-user','password':'wrong'})[0] == 429
PY
count=$(docker exec "$cid" psql -U sigap_test -d sigap_test -tAc "SELECT count(*) FROM identity_audit_events WHERE action IN ('login','logout')")
[ "$count" = 13 ]
denied_count=$(docker exec "$cid" psql -U sigap_test -d sigap_test -tAc "SELECT count(*) FROM identity_audit_events WHERE action = 'session_denied' AND outcome = 'denied'")
[ "$denied_count" = 4 ]
python3 - "$port" "$cid" <<'PY'
import json, subprocess, sys, urllib.request, urllib.error
base = 'http://127.0.0.1:' + sys.argv[1] + '/api/v1/auth/'
def call(path, method='GET', body=None, headers=None):
    h = {'Origin':'http://127.0.0.1:5173', **(headers or {})}
    if body is not None: body = json.dumps(body).encode(); h['Content-Type']='application/json'
    try: res = urllib.request.urlopen(urllib.request.Request(base+path, data=body, headers=h, method=method), timeout=10)
    except urllib.error.HTTPError as err: res = err
    return res.status, res.headers, json.load(res)
def login(password):
    return call('login','POST',{'username':'change-user','password':password})
status, headers, body = login('synthetic-only-password'); assert status == 200 and 'mustChangeCredentials' not in body['data']['user']
cookie = headers['Set-Cookie'].split(';')[0]; csrf = body['data']['csrfToken']
status, headers, _ = login('synthetic-only-password'); assert status == 200
second_cookie = headers['Set-Cookie'].split(';')[0]
payload = {'currentPassword':'synthetic-only-password','newPassword':'synthetic-new-password'}
auth = {'Cookie':cookie,'X-CSRF-Token':csrf}
assert call('change-password','POST',payload,{'Cookie':cookie})[0] == 403
assert call('change-password','POST',{'currentPassword':'wrong','newPassword':'synthetic-new-password'},auth)[0] == 401
assert call('change-password','POST',{'currentPassword':'synthetic-only-password','newPassword':'short'},auth)[0] == 422
assert call('change-password','POST',{'currentPassword':'synthetic-only-password','newPassword':'synthetic-only-password'},auth)[0] == 422
psql = ['docker','exec',sys.argv[2],'psql','-U','sigap_test','-d','sigap_test','-v','ON_ERROR_STOP=1','-c']
subprocess.run(psql+["CREATE FUNCTION reject_password_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit failure'; END $$; CREATE TRIGGER reject_password_audit BEFORE INSERT ON identity_audit_events FOR EACH ROW WHEN (NEW.action = 'password_change' AND NEW.outcome = 'success') EXECUTE FUNCTION reject_password_audit()"], check=True, stdout=subprocess.DEVNULL)
assert call('change-password','POST',payload,auth)[0] == 503
assert call('me',headers={'Cookie':cookie})[0] == 200
subprocess.run(psql+['DROP TRIGGER reject_password_audit ON identity_audit_events; DROP FUNCTION reject_password_audit()'], check=True, stdout=subprocess.DEVNULL)
assert call('change-password','POST',payload,auth)[0] == 200
assert call('me',headers={'Cookie':cookie})[0] == 401
assert call('me',headers={'Cookie':second_cookie})[0] == 401
assert login('synthetic-only-password')[0] == 401
status, _, data = login('synthetic-new-password'); assert status == 200 and 'mustChangeCredentials' not in data['data']['user']
for role in ('PENGAJAR', 'ADMIN', 'KEAMANAN', 'UKS'):
    status, headers, data = call('login','POST',{'username':role.lower()+'-role-user','password':'synthetic-only-password'})
    assert status == 200 and data['data']['user']['role']['name'] == role
    assert 'mustChangeCredentials' not in data['data']['user']
    session_cookie = headers['Set-Cookie'].split(';')[0]
    status, _, data = call('me',headers={'Cookie':session_cookie})
    assert status == 200 and data['data']['user']['role']['name'] == role
    assert 'mustChangeCredentials' not in data['data']['user']
PY
docker exec "$cid" psql -U sigap_test -d sigap_test -v ON_ERROR_STOP=1 -c "INSERT INTO identity_users(id,username,display_name,password_hash,enabled) VALUES ('00000000-0000-4000-8000-000000000004','contract-user','Synthetic Contract','\$2b\$04\$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',true),('00000000-0000-4000-8000-000000000005','contract-change-user','Synthetic Contract Change','\$2b\$04\$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',true)" >/dev/null
node "$root/openapi/verify-runtime.mjs" "http://127.0.0.1:$port"
if grep -Eq 'synthetic-only-password|sigap_session=' "$work/log"; then printf 'Sensitive data in logs.\n' >&2; exit 1; fi
printf 'A0 integration: disabled staged users, reconciliation, credentials, origin/CSRF, session revocation and audit passed.\n'
