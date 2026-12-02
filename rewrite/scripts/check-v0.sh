#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-v0.XXXXXX")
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
docker exec -i "$cid" psql -U sigap_test -d sigap_test -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
INSERT INTO identity_roles(id,name) VALUES ('00000000-0000-4000-8000-000000000101','Synthetic');
INSERT INTO identity_users(id,username,display_name,password_hash,enabled,role_id) VALUES
 ('00000000-0000-4000-8000-000000000001','allowed','Synthetic','$2b$04$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',true,'00000000-0000-4000-8000-000000000101'),
 ('00000000-0000-4000-8000-000000000002','denied','Synthetic','$2b$04$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',true,'00000000-0000-4000-8000-000000000101'),
 ('00000000-0000-4000-8000-000000000003','both','Synthetic','$2b$04$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',true,'00000000-0000-4000-8000-000000000101'),
 ('00000000-0000-4000-8000-000000000004','no-scope','Synthetic','$2b$04$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',true,'00000000-0000-4000-8000-000000000101');
INSERT INTO access_permissions(id,resource,action) VALUES ('00000000-0000-4000-8000-000000000201','student','view');
INSERT INTO access_role_permissions VALUES ('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000201');
INSERT INTO access_user_overrides VALUES ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000201',false);
INSERT INTO academic_dormitories(id,name,group_scope) VALUES ('00000000-0000-4000-8000-000000000301','Synthetic A','PUTRA'),('00000000-0000-4000-8000-000000000302','Synthetic B','PUTRI'),('00000000-0000-4000-8000-000000000303','Synthetic C','PUTRA');
INSERT INTO access_role_dormitories VALUES ('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000301');
INSERT INTO access_user_dormitories VALUES ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000302'),('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000302');
INSERT INTO access_user_groups VALUES ('00000000-0000-4000-8000-000000000001','PUTRA'),('00000000-0000-4000-8000-000000000003','PUTRA'),('00000000-0000-4000-8000-000000000003','PUTRI');
INSERT INTO academic_tracks(id,name) VALUES ('00000000-0000-4000-8000-000000000401','Synthetic fan');
INSERT INTO academic_classes(id,name,dormitory_id,track_id) VALUES ('00000000-0000-4000-8000-000000000501','Synthetic class','00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000401');
INSERT INTO academic_students(id,nis,name,group_scope,status,dormitory_id,class_id) VALUES ('00000000-0000-4000-8000-000000000601','test-1','Synthetic Alpha','PUTRA','ACTIVE','00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000501'),('00000000-0000-4000-8000-000000000602','test-2','Synthetic Beta','PUTRI','ACTIVE','00000000-0000-4000-8000-000000000302',NULL),('00000000-0000-4000-8000-000000000603','test-3','Synthetic Gamma','PUTRA','ACTIVE','00000000-0000-4000-8000-000000000303',NULL);
SQL
"$target/debug/sigap-backend" >"$work/out" 2>"$work/log" & pid=$!
live=0
for _ in $(seq 1 60); do if curl -fsS "http://127.0.0.1:$port/health/live" -o /dev/null 2>/dev/null; then live=1; break; fi; if ! kill -0 "$pid" 2>/dev/null; then cat "$work/log" >&2; exit 1; fi; sleep 1; done
[ "$live" = 1 ]
node "$root/openapi/verify-v0-runtime.mjs" "http://127.0.0.1:$port"
python3 - "$port" "$cid" <<'PY'
import json, subprocess, sys, urllib.request, urllib.error
base='http://127.0.0.1:'+sys.argv[1]+'/api/v1/'
def call(path, method='GET', body=None, cookie=None):
    headers={'Origin':'http://127.0.0.1:5173'}
    if cookie: headers['Cookie']=cookie
    if body is not None: body=json.dumps(body).encode(); headers['Content-Type']='application/json'
    try: response=urllib.request.urlopen(urllib.request.Request(base+path,data=body,headers=headers,method=method),timeout=10)
    except urllib.error.HTTPError as exc: response=exc
    return response.status,response.headers,json.load(response)
def login(username):
    status, headers, _ = call('auth/login','POST',{'username':username,'password':'synthetic-only-password'})
    assert status==200
    return headers['Set-Cookie'].split(';')[0]
assert call('students')[0]==401
a=login('allowed'); d=login('denied'); b=login('both'); n=login('no-scope')
assert call('students',cookie=d)[0]==403
status,_,data=call('students',cookie=a); assert status==200 and len(data['data'])==1 and data['data'][0]['nis']=='test-1' and data['data'][0]['class']['track']['name']=='Synthetic fan' and data['meta']['pagination']['total']==1
assert call('students/00000000-0000-4000-8000-000000000602',cookie=a)[0]==404
assert call('students/00000000-0000-4000-8000-000000000603',cookie=a)[0]==404
assert call('students/00000000-0000-4000-8000-000000000601',cookie=a)[0]==200
status,_,data=call('students?limit=1&page=2',cookie=b); assert status==200 and len(data['data'])==1 and data['data'][0]['nis']=='test-2' and data['meta']['pagination']['total']==2 and data['meta']['pagination']['totalPages']==2
assert call('students?search=test-2',cookie=a)[2]['data']==[]
assert call('students?status=INACTIVE',cookie=a)[2]['data']==[]
assert call('students?status=invalid',cookie=a)[0]==400
assert call('students',cookie=n)[2]['data']==[]
for q in ('page=0','limit=101','dormitoryId=invalid','unknown=x'):
    status,_,error=call('students?'+q,cookie=a); assert status==400 and error['error']['code']=='INVALID_QUERY', q
psql=['docker','exec',sys.argv[2],'psql','-U','sigap_test','-d','sigap_test','-v','ON_ERROR_STOP=1','-c']
subprocess.run(psql+["CREATE FUNCTION reject_access_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$; CREATE TRIGGER reject_access_audit BEFORE INSERT ON access_audit_events FOR EACH ROW EXECUTE FUNCTION reject_access_audit()"],check=True,stdout=subprocess.DEVNULL)
assert call('students',cookie=a)[0]==503
subprocess.run(psql+['DROP TRIGGER reject_access_audit ON access_audit_events'],check=True,stdout=subprocess.DEVNULL)
subprocess.run(psql+["UPDATE identity_sessions SET revoked_at=now() WHERE user_id='00000000-0000-4000-8000-000000000001'"],check=True,stdout=subprocess.DEVNULL)
assert call('students',cookie=a)[0]==401
PY
if grep -Eq 'synthetic-only-password|sigap_session=|Synthetic Alpha|test-1' "$work/log"; then printf 'Sensitive data in logs.\n' >&2; exit 1; fi
printf 'V0 integration: access, scopes, pagination, sessions and audit passed.\n'
