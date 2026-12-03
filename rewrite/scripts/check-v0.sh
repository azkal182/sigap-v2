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
INSERT INTO access_user_dormitories(user_id,dormitory_id) SELECT id,'00000000-0000-4000-8000-000000000301' FROM identity_users;
INSERT INTO access_user_dormitories VALUES ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000302'),('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000302');
INSERT INTO access_user_groups VALUES ('00000000-0000-4000-8000-000000000001','PUTRA'),('00000000-0000-4000-8000-000000000003','PUTRA'),('00000000-0000-4000-8000-000000000003','PUTRI');
INSERT INTO academic_tracks(id,name) VALUES ('00000000-0000-4000-8000-000000000401','Synthetic fan');
INSERT INTO academic_classes(id,name,dormitory_id,track_id) VALUES ('00000000-0000-4000-8000-000000000501','Synthetic class','00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000401');
INSERT INTO academic_students(id,nis,name,group_scope,status,dormitory_id,class_id) VALUES ('00000000-0000-4000-8000-000000000601','test-1','Synthetic Alpha','PUTRA','ACTIVE','00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000501'),('00000000-0000-4000-8000-000000000602','test-2','Synthetic Beta','PUTRI','ACTIVE','00000000-0000-4000-8000-000000000302',NULL),('00000000-0000-4000-8000-000000000603','test-3','Synthetic Gamma','PUTRA','ACTIVE','00000000-0000-4000-8000-000000000303',NULL);
SQL
docker exec -i "$cid" psql -U sigap_test -d sigap_test -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
BEGIN;
DO $$ BEGIN
 IF access_is_user_within_authority('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003') THEN RAISE EXCEPTION 'scope escalation'; END IF;
 IF NOT access_is_user_within_authority('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001') THEN RAISE EXCEPTION 'valid scope denied'; END IF;
END $$;
INSERT INTO access_permissions(id,resource,action) VALUES ('00000000-0000-4000-8000-000000000202','role','edit');
INSERT INTO access_user_overrides VALUES ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000202',true);
DO $$ BEGIN
 IF access_is_user_within_authority('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001') THEN RAISE EXCEPTION 'permission escalation'; END IF;
END $$;
UPDATE identity_users SET enabled=false WHERE username='allowed';
DO $$ BEGIN
 IF access_is_user_within_authority('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001') THEN RAISE EXCEPTION 'disabled target permission hidden'; END IF;
END $$;
DELETE FROM access_user_overrides WHERE user_id='00000000-0000-4000-8000-000000000001';
DO $$ BEGIN
 IF access_is_user_within_authority('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003') THEN RAISE EXCEPTION 'disabled actor'; END IF;
 IF NOT access_is_user_within_authority('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001') THEN RAISE EXCEPTION 'disabled target lost scopes'; END IF;
END $$;
ROLLBACK;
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
assert call('access/me')[0]==401
status,_,own=call('access/me',cookie=a); assert status==200 and own['data']['groupScopes']==['PUTRA'] and any(p['resource']=='student' and p['action']=='view' for p in own['data']['permissions']) and all(d['groupScope']=='PUTRA' for d in own['data']['dormitories'])
assert not any(p['resource']=='student' and p['action']=='view' for p in call('access/me',cookie=d)[2]['data']['permissions'])
psql=['docker','exec',sys.argv[2],'psql','-U','sigap_test','-d','sigap_test','-v','ON_ERROR_STOP=1','-c']
subprocess.run(psql+["CREATE FUNCTION reject_own_access_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$; CREATE TRIGGER reject_own_access_audit BEFORE INSERT ON access_admin_audit_events FOR EACH ROW WHEN (NEW.action='access.me') EXECUTE FUNCTION reject_own_access_audit()"],check=True,stdout=subprocess.DEVNULL)
assert call('access/me',cookie=a)[0]==503
subprocess.run(psql+['DROP TRIGGER reject_own_access_audit ON access_admin_audit_events'],check=True,stdout=subprocess.DEVNULL)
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
python3 - "$port" "$cid" <<'PYTEST'
import json, subprocess, sys, urllib.request, urllib.error
base='http://127.0.0.1:'+sys.argv[1]+'/api/v1/'
psql=['docker','exec',sys.argv[2],'psql','-U','sigap_test','-d','sigap_test','-v','ON_ERROR_STOP=1','-c']
def sql(q): subprocess.run(psql+[q],check=True,stdout=subprocess.DEVNULL)
def call(path, method='GET', body=None, cookie=None, csrf=None, origin='http://127.0.0.1:5173'):
    h={'Origin':origin}
    if cookie: h['Cookie']=cookie
    if csrf: h['X-CSRF-Token']=csrf
    if body is not None: body=json.dumps(body).encode(); h['Content-Type']='application/json'
    try: r=urllib.request.urlopen(urllib.request.Request(base+path,data=body,headers=h,method=method),timeout=20)
    except urllib.error.HTTPError as e: r=e
    return r.status,r.headers,json.load(r)
def login(name,password='synthetic-only-password'):
    status,h,b=call('auth/login','POST',{'username':name,'password':password}); assert status==200
    return h['Set-Cookie'].split(';')[0],b['data']['csrfToken']
sql("INSERT INTO access_permissions(id,resource,action) VALUES ('00000000-0000-4000-8000-000000000203','user','edit'); INSERT INTO access_user_overrides VALUES ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000203',true),('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000203',true)")
sql("INSERT INTO access_permissions(id,resource,action) VALUES ('00000000-0000-4000-8000-000000000204','user','view'); INSERT INTO access_user_overrides VALUES ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000204',true),('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000204',true)")
sql("INSERT INTO access_permissions(id,resource,action) VALUES ('00000000-0000-4000-8000-000000000205','user','add'),('00000000-0000-4000-8000-000000000206','role','delete'); INSERT INTO access_user_overrides VALUES ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000205',true); INSERT INTO identity_roles(id,name) VALUES ('00000000-0000-4000-8000-000000000102','Synthetic privileged'); INSERT INTO access_role_permissions VALUES ('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000206')")
sql("INSERT INTO access_permissions(id,resource,action) VALUES ('00000000-0000-4000-8000-000000000207','role','add'),('00000000-0000-4000-8000-000000000208','role','edit'); INSERT INTO access_user_overrides VALUES ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000207',true),('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000208',true)")
admin,csrf=login('both'); target,target_csrf=login('no-scope'); restricted,restricted_csrf=login('allowed')
# A deny override outside actor authority is still a managed right; hiding it
# must not allow another admin to clear it and expose a dormant role grant.
sql("INSERT INTO access_user_overrides VALUES ('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000206',false)")
assert call('users/00000000-0000-4000-8000-000000000004',cookie=admin)[0]==404
protected_access={'roleId':'00000000-0000-4000-8000-000000000101','groups':[],'dormitoryIds':[],'permissionOverrides':[]}
assert call('users/00000000-0000-4000-8000-000000000004/access','PUT',protected_access,admin,csrf)[0]==403
sql("DELETE FROM access_user_overrides WHERE user_id='00000000-0000-4000-8000-000000000004' AND permission_id='00000000-0000-4000-8000-000000000206'")
# This actor has the PUTRI dormitory assignment but only PUTRA group scope.
# The dormant cross-group assignment must not allow delegating that dormitory.
assert call('users/00000000-0000-4000-8000-000000000004/access','PUT',{**protected_access,'dormitoryIds':['00000000-0000-4000-8000-000000000302']},restricted,restricted_csrf)[0]==403
new_user={'username':'new-synthetic','name':'Synthetic New','password':'synthetic-new-user-password','roleId':'00000000-0000-4000-8000-000000000101','groups':['PUTRI'],'dormitoryIds':['00000000-0000-4000-8000-000000000302'],'enabled':True}
assert call('users','POST',new_user)[0]==401
assert call('users','POST',new_user,admin)[0]==403
assert call('users','POST',{**new_user,'roleId':'00000000-0000-4000-8000-000000000102'},admin,csrf)[0]==403
assert call('users','POST',{**new_user,'permissionOverrides':[{'permissionId':'00000000-0000-4000-8000-000000000206','allow':True}]},admin,csrf)[0]==403
assert call('users','POST',{**new_user,'dormitoryIds':['00000000-0000-4000-8000-000000000303']},admin,csrf)[0]==403
sql("CREATE FUNCTION reject_create_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$; CREATE TRIGGER reject_create_audit BEFORE INSERT ON access_admin_audit_events FOR EACH ROW WHEN (NEW.action = 'user.create' AND NEW.outcome='success') EXECUTE FUNCTION reject_create_audit()")
assert call('users','POST',new_user,admin,csrf)[0]==503
assert call('auth/login','POST',{'username':'new-synthetic','password':'synthetic-new-user-password'})[0]==401
sql('DROP TRIGGER reject_create_audit ON access_admin_audit_events')
status,headers,created=call('users','POST',new_user,admin,csrf); assert status==201 and headers['Location'].endswith(created['data']['id'])
assert call('users','POST',new_user,admin,csrf)[0]==409
new_cookie,_=login('new-synthetic','synthetic-new-user-password')
access_path='users/'+created['data']['id']+'/access'
access={'roleId':'00000000-0000-4000-8000-000000000101','groups':['PUTRA'],'dormitoryIds':[],'permissionOverrides':[]}
assert call(access_path,'PUT',access)[0]==401
assert call(access_path,'PUT',access,admin)[0]==403
assert call('users/00000000-0000-4000-8000-000000000003/access','PUT',access,admin,csrf)[0]==403
assert call(access_path,'PUT',{**access,'roleId':'00000000-0000-4000-8000-000000000102'},admin,csrf)[0]==403
assert call(access_path,'PUT',{**access,'dormitoryIds':['00000000-0000-4000-8000-000000000303']},admin,csrf)[0]==403
assert call(access_path,'PUT',{**access,'permissionOverrides':[{'permissionId':'00000000-0000-4000-8000-000000000206','allow':True}]},admin,csrf)[0]==403
sql("CREATE FUNCTION reject_access_change_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$; CREATE TRIGGER reject_access_change_audit BEFORE INSERT ON access_admin_audit_events FOR EACH ROW WHEN (NEW.action = 'user.access' AND NEW.outcome='success') EXECUTE FUNCTION reject_access_change_audit()")
assert call(access_path,'PUT',access,admin,csrf)[0]==503
assert call('auth/me',cookie=new_cookie)[0]==200
sql('DROP TRIGGER reject_access_change_audit ON access_admin_audit_events')
assert call(access_path,'PUT',access,admin,csrf)[0]==200
assert call('auth/me',cookie=new_cookie)[0]==401
assert call('admin/catalog/roles')[0]==401
assert call('admin/catalog/roles',cookie=target)[0]==403
status,_,roles=call('admin/catalog/roles',cookie=admin); assert status==200 and all(role['name']!='Synthetic privileged' for role in roles['data'])
status,_,dorms=call('admin/catalog/dormitories',cookie=restricted); assert status==200 and all(d['groupScope']=='PUTRA' for d in dorms['data'])
status,_,perms=call('admin/catalog/permissions',cookie=admin); assert status==200 and not any(p['resource']=='role' and p['action']=='delete' for p in perms['data'])
role_body={'name':'Synthetic new role','permissionIds':['00000000-0000-4000-8000-000000000201'],'dormitoryIds':[]}
assert call('roles','POST',role_body)[0]==401
assert call('roles','POST',role_body,admin)[0]==403
assert call('roles','POST',{**role_body,'permissionIds':['00000000-0000-4000-8000-000000000206']},admin,csrf)[0]==403
sql("CREATE FUNCTION reject_role_create_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$; CREATE TRIGGER reject_role_create_audit BEFORE INSERT ON access_admin_audit_events FOR EACH ROW WHEN (NEW.action = 'role.create' AND NEW.outcome='success') EXECUTE FUNCTION reject_role_create_audit()")
assert call('roles','POST',role_body,admin,csrf)[0]==503
assert all(role['name']!='Synthetic new role' for role in call('admin/catalog/roles',cookie=admin)[2]['data'])
sql('DROP TRIGGER reject_role_create_audit ON access_admin_audit_events')
status,role_headers,role=call('roles','POST',role_body,admin,csrf); assert status==201
role_id=role['data']['id']; assert role_headers['Location'].endswith(role_id)
assert call('roles','POST',role_body,admin,csrf)[0]==409
status,_,role_detail=call('roles/'+role_id,cookie=admin); assert status==200 and role_detail['data']['permissionIds']==['00000000-0000-4000-8000-000000000201']
assert call('roles/00000000-0000-4000-8000-000000000102',cookie=admin)[0]==404
assert call('roles/00000000-0000-4000-8000-000000000101','PUT',role_body,admin,csrf)[0]==403
assert call('roles/00000000-0000-4000-8000-000000000102','PUT',role_body,admin,csrf)[0]==403
sql("INSERT INTO identity_users(id,username,display_name,password_hash,enabled,role_id) SELECT '00000000-0000-4000-8000-000000000099','outside-synthetic','Synthetic Outside',password_hash,true,'"+role_id+"' FROM identity_users WHERE username='both'; INSERT INTO access_user_overrides VALUES('00000000-0000-4000-8000-000000000099','00000000-0000-4000-8000-000000000206',true)")
assert call('roles/'+role_id,'PUT',role_body,admin,csrf)[0]==403
sql("DELETE FROM access_user_overrides WHERE user_id='00000000-0000-4000-8000-000000000099'; DELETE FROM identity_users WHERE id='00000000-0000-4000-8000-000000000099'")
assert call('roles/'+role_id,'PUT',{**role_body,'dormitoryIds':['00000000-0000-4000-8000-000000000303']},admin,csrf)[0]==400
# A competing access change holds the same admin lock and revokes role:edit.
# The queued role update must recheck the current permission after the lock.
import time
lock_sql="BEGIN; SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0)); UPDATE access_user_overrides SET allow=false WHERE user_id='00000000-0000-4000-8000-000000000003' AND permission_id='00000000-0000-4000-8000-000000000208'; SELECT pg_sleep(2); COMMIT"
proc=subprocess.Popen(psql+[lock_sql],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
probe=['docker','exec',sys.argv[2],'psql','-U','sigap_test','-d','sigap_test','-tAc',"SELECT pg_try_advisory_lock(hashtextextended('sigap-access-admin-v1',0))"]
held=False
for _ in range(40):
    if subprocess.check_output(probe,text=True).strip()=='f': held=True; break
    time.sleep(.05)
assert held, 'concurrent transaction did not acquire lock'
assert call('roles/'+role_id,'PUT',{**role_body,'name':'Must not update'},admin,csrf)[0]==403
assert proc.wait(timeout=10)==0
sql("UPDATE access_user_overrides SET allow=true WHERE user_id='00000000-0000-4000-8000-000000000003' AND permission_id='00000000-0000-4000-8000-000000000208'")
# A0 logout can revoke the session without the V0a advisory lock. Mutations
# must wait for that session row and revalidate before committing.
import hashlib
session_digest=hashlib.sha256(admin.split('=',1)[1].encode()).hexdigest()
session_sql="BEGIN; UPDATE identity_sessions SET revoked_at=now() WHERE token_hash=decode('"+session_digest+"','hex'); SELECT pg_advisory_xact_lock(hashtextextended('sigap-test-session-lock',0)); SELECT pg_sleep(2); COMMIT"
proc=subprocess.Popen(psql+[session_sql],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
probe=['docker','exec',sys.argv[2],'psql','-U','sigap_test','-d','sigap_test','-tAc',"SELECT pg_try_advisory_lock(hashtextextended('sigap-test-session-lock',0))"]
held=False
for _ in range(40):
    if subprocess.check_output(probe,text=True).strip()=='f': held=True; break
    time.sleep(.05)
assert held, 'session revocation transaction did not start'
assert call('roles/'+role_id,'PUT',role_body,admin,csrf)[0]==403
assert proc.wait(timeout=10)==0
admin,csrf=login('both')
assert call(access_path,'PUT',{**access,'roleId':role_id},admin,csrf)[0]==200
new_cookie,_=login('new-synthetic','synthetic-new-user-password')
sql("CREATE FUNCTION reject_role_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$; CREATE TRIGGER reject_role_audit BEFORE INSERT ON access_admin_audit_events FOR EACH ROW WHEN (NEW.action = 'role.update' AND NEW.outcome='success') EXECUTE FUNCTION reject_role_audit()")
assert call('roles/'+role_id,'PUT',{**role_body,'permissionIds':[]},admin,csrf)[0]==503
assert call('auth/me',cookie=new_cookie)[0]==200
sql('DROP TRIGGER reject_role_audit ON access_admin_audit_events')
assert call('roles/'+role_id,'PUT',{**role_body,'permissionIds':[]},admin,csrf)[0]==200
assert call('auth/me',cookie=new_cookie)[0]==401
sql("INSERT INTO access_user_overrides VALUES ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000206',true)")
assert call('roles/'+role_id,'DELETE',cookie=admin,csrf=csrf)[0]==403
assert call(access_path,'PUT',access,admin,csrf)[0]==200
assert call('roles/'+role_id,'DELETE',cookie=admin,csrf=csrf)[0]==200
assert call('roles/'+role_id,cookie=admin)[0]==404
assert call('users')[0]==401
assert call('users',cookie=target)[0]==403
status,_,users=call('users',cookie=restricted); assert status==200 and all(u['username']!='both' for u in users['data']) and users['meta']['pagination']['total']==len(users['data'])
assert 'password' not in json.dumps(users).lower()
assert call('users?page=0',cookie=admin)[0]==400
assert call('users/00000000-0000-4000-8000-000000000003',cookie=restricted)[0]==404
status,_,detail=call('users/00000000-0000-4000-8000-000000000004',cookie=admin); assert status==200 and detail['data']['username']=='no-scope' and 'permissionIds' in detail['data'] and 'password' not in json.dumps(detail).lower()
path='users/00000000-0000-4000-8000-000000000004/reset-password'
payload={'newPassword':'synthetic-reset-password'}
assert call(path,'POST',payload)[0]==401
assert call(path,'POST',payload,admin)[0]==403
assert call(path,'POST',payload,admin,csrf,origin='http://evil.invalid')[0]==403
assert call('users/00000000-0000-4000-8000-000000000003/reset-password','POST',payload,restricted,restricted_csrf)[0]==403
assert call(path,'POST',{'newPassword':'short'},admin,csrf)[0]==422
sql("CREATE FUNCTION reject_admin_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$; CREATE TRIGGER reject_admin_audit BEFORE INSERT ON access_admin_audit_events FOR EACH ROW WHEN (NEW.outcome = 'success') EXECUTE FUNCTION reject_admin_audit()")
assert call(path,'POST',payload,admin,csrf)[0]==503
assert call('auth/me',cookie=target)[0]==200
sql('DROP TRIGGER reject_admin_audit ON access_admin_audit_events')
status,h,body=call(path,'POST',payload,admin,csrf); assert status==200 and body['data']['changed'] is True and body['meta']['requestId']==h['X-Request-Id']
assert call('auth/me',cookie=target)[0]==401
assert call('auth/login','POST',{'username':'no-scope','password':'synthetic-only-password'})[0]==401
target,_=login('no-scope','synthetic-reset-password')
user_path='users/00000000-0000-4000-8000-000000000004'
assert call(user_path,'PATCH',{'enabled':False},admin)[0]==403
assert call(user_path,'PATCH',{},admin,csrf)[0]==400
assert call(user_path,'PATCH',{'name':None,'enabled':True},admin,csrf)[0]==400
assert call(user_path,'PATCH',{'enabled':False},admin,csrf)[0]==403
sql("INSERT INTO access_permissions(id,resource,action) VALUES ('00000000-0000-4000-8000-000000000209','user','delete'); INSERT INTO access_user_overrides VALUES ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000209',true)")
assert call('users/00000000-0000-4000-8000-000000000003','PATCH',{'enabled':False},restricted,restricted_csrf)[0]==403
sql("CREATE TRIGGER reject_admin_audit BEFORE INSERT ON access_admin_audit_events FOR EACH ROW WHEN (NEW.action = 'user.update') EXECUTE FUNCTION reject_admin_audit()")
assert call(user_path,'PATCH',{'enabled':False},admin,csrf)[0]==503
assert call('auth/me',cookie=target)[0]==200
sql('DROP TRIGGER reject_admin_audit ON access_admin_audit_events')
assert call(user_path,'PATCH',{'name':'Synthetic renamed','enabled':False},admin,csrf)[0]==200
assert call('auth/me',cookie=target)[0]==401
assert call('auth/login','POST',{'username':'no-scope','password':'synthetic-reset-password'})[0]==401
assert call(user_path,'PATCH',{'enabled':True},admin,csrf)[0]==200
target,_=login('no-scope','synthetic-reset-password')
assert call(user_path,'PATCH',{'username':'both'},admin,csrf)[0]==409
assert call('auth/me',cookie=target)[0]==200
assert call(user_path,'PATCH',{'username':'renamed-synthetic'},admin,csrf)[0]==200
assert call('auth/me',cookie=target)[0]==401
login('renamed-synthetic','synthetic-reset-password')
# Restore the fixture for independent contract checks.
assert call(user_path,'PATCH',{'username':'no-scope'},admin,csrf)[0]==200
# Legacy user:delete permits deactivation without implicitly granting user:edit.
sql("INSERT INTO identity_users(id,username,display_name,password_hash,enabled,role_id) SELECT '00000000-0000-4000-8000-000000000098','delete-only','Synthetic Delete',password_hash,true,'00000000-0000-4000-8000-000000000101' FROM identity_users WHERE username='both'; INSERT INTO access_user_overrides VALUES ('00000000-0000-4000-8000-000000000098','00000000-0000-4000-8000-000000000209',true); INSERT INTO access_user_groups VALUES ('00000000-0000-4000-8000-000000000098','PUTRA'); INSERT INTO access_user_dormitories VALUES ('00000000-0000-4000-8000-000000000098','00000000-0000-4000-8000-000000000301')")
delete_actor,delete_csrf=login('delete-only')
assert call(user_path,'PATCH',{'name':'Not authorized'},delete_actor,delete_csrf)[0]==403
assert call(user_path,'PATCH',{'enabled':False},delete_actor,delete_csrf)[0]==200
assert call(user_path,'PATCH',{'enabled':True},admin,csrf)[0]==200
# Rate limiting is persisted per actor, and rejects before bcrypt.
import hashlib
for kind in ('admin-password-reset:', 'admin-user-create:'):
    key=hashlib.sha256((kind+'00000000-0000-4000-8000-000000000003').encode()).hexdigest()
    sql("INSERT INTO identity_login_limits(key_hash,window_start,attempts) VALUES(decode('"+key+"','hex'),now(),10) ON CONFLICT(key_hash) DO UPDATE SET window_start=now(),attempts=10")
    if kind=='admin-password-reset:': assert call(path,'POST',payload,admin,csrf)[0]==429
    else: assert call('users','POST',{**new_user,'username':'rate-limit-synthetic'},admin,csrf)[0]==429
    sql("DELETE FROM identity_login_limits WHERE key_hash=decode('"+key+"','hex')")
sql("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM access_admin_audit_events WHERE action='user.access' AND outcome='success' AND details ? 'before' AND details ? 'after') THEN RAISE EXCEPTION 'missing user access audit'; END IF; IF NOT EXISTS(SELECT 1 FROM access_admin_audit_events WHERE action='role.update' AND outcome='success' AND details ? 'before' AND details ? 'after') THEN RAISE EXCEPTION 'missing role audit'; END IF; IF EXISTS(SELECT 1 FROM access_admin_audit_events WHERE details::text ILIKE '%synthetic%') THEN RAISE EXCEPTION 'sensitive data in audit'; END IF; END $$")
PYTEST
node "$root/openapi/verify-v0a-runtime.mjs" "http://127.0.0.1:$port"
if grep -Eq 'synthetic-only-password|synthetic-reset-password|synthetic-new-user-password|synthetic-contract-password|sigap_session=|Synthetic Alpha|new-synthetic|test-1' "$work/log"; then printf 'Sensitive data in logs.\n' >&2; exit 1; fi
printf 'V0 integration: access, scopes, pagination, sessions and audit passed.\n'
