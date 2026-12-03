import {readFile} from 'node:fs/promises'
import Ajv from 'ajv/dist/2020.js'
import {parse} from 'yaml'
import {execFileSync} from 'node:child_process'
const base=process.argv[2], container=process.argv[3]
function sql(q){execFileSync('docker',['exec','-i',container,'psql','-U','sigap_test','-d','sigap_test','-v','ON_ERROR_STOP=1','-q'],{input:q,stdio:['pipe','ignore','pipe']})}
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error('Loopback only')
const spec=parse(await readFile(new URL('./openapi.yaml',import.meta.url),'utf8'))
const ajv=new Ajv({strict:false,validateFormats:false})
async function login(username){const r=await fetch(base+'/api/v1/auth/login',{method:'POST',headers:{origin:'http://127.0.0.1:5173','content-type':'application/json'},body:JSON.stringify({username,password:'synthetic-only-password'})});if(r.status!==200)throw Error('login');return {cookie:r.headers.get('set-cookie').split(';')[0],csrf:(await r.json()).data.csrfToken}}
async function check(template,path,expected,cookie){
 const r=await fetch(base+path,{headers:cookie?{cookie}:{}}); let d=spec.paths[template].get.responses[String(r.status)]
 if(!d)throw Error(`Undocumented ${r.status}`);if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const payload=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(payload))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Expected ${expected}, got ${r.status}`);return payload
}
const path='/api/v1/students/', template='/api/v1/students/{id}/history', one='00000000-0000-4000-8000-000000000601',two='00000000-0000-4000-8000-000000000602',ambiguous='00000000-0000-4000-8000-000000000603'
await check(template,path+one+'/history',401)
const fullSession=await login('allowed'),partialSession=await login('partial'),deniedSession=await login('denied')
const full=fullSession.cookie,partial=partialSession.cookie,denied=deniedSession.cookie
const optionsPath='/api/v1/student-placement-options'
await check(optionsPath,optionsPath,401)
await check(optionsPath,optionsPath,403,denied)
const options=await check(optionsPath,optionsPath,200,partial)
if(options.data.dormitories.length!==1 || options.data.classes.length!==1 || options.data.dormitories[0].groupScope!=='PUTRA')throw Error('placement options scope failed')
await check(template,path+one+'/history',403,denied)
sql("INSERT INTO academic_legacy_student_exit(student_id,legacy_student_id,exit_reason) VALUES ('00000000-0000-4000-8000-000000000601','synthetic-legacy-student','Synthetic reason')")
const history=await check(template,path+one+'/history',200,partial)
if(history.data.length!==2||history.data.some(x=>x.timeBasis!=='LEGACY_UNKNOWN'))throw Error('history mismatch')
await check(template,path+two+'/history',404,partial)
await check(template,path+ambiguous+'/history',404,full)
await check(template,path+two+'/history',200,full)
await check(template,path+one+'/history?limit=0',400,partial)
const page=await check(template,path+one+'/history?limit=1',200,partial)
if(page.data.length!==1||page.meta.pagination.total!==2)throw Error('pagination')
async function search(session,body,expected,csrf=true){
 const headers={cookie:session.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json'};if(csrf)headers['x-csrf-token']=session.csrf
 const r=await fetch(base+'/api/v1/external-members/search',{method:'POST',headers,body:JSON.stringify(body)})
 let d=spec.paths['/api/v1/external-members/search'].post.responses[String(r.status)];if(!d)throw Error('Undocumented search status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Search expected ${expected}, got ${r.status}`);return p
}
await search(partialSession,{search:'a'},400)
await search(partialSession,{search:'ok'},403,false)
await search(deniedSession,{search:'ok'},403)
const found=await search(partialSession,{search:'ok'},200)
if(found.data.length!==1||found.data[0].memberId!=='SYNTHETIC-A')throw Error('external group restriction failed')
async function create(session,body,expected){
 const r=await fetch(base+'/api/v1/students',{method:'POST',headers:{cookie:session.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json','x-csrf-token':session.csrf},body:JSON.stringify(body)})
 let d=spec.paths['/api/v1/students'].post.responses[String(r.status)];if(!d)throw Error('Undocumented create status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Create expected ${expected}, got ${r.status}`);return p
}
const input={memberId:'SYNTHETIC-A',dormitoryId:'00000000-0000-4000-8000-000000000301'}
await create(deniedSession,input,403)
await create(partialSession,{...input,dormitoryId:'00000000-0000-4000-8000-000000000302'},404)
sql("CREATE FUNCTION fail_student_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$; CREATE TRIGGER fail_student BEFORE INSERT ON student_mutation_audit_events FOR EACH ROW EXECUTE FUNCTION fail_student_audit()")
await create(partialSession,input,503)
sql('DROP TRIGGER fail_student ON student_mutation_audit_events; DROP FUNCTION fail_student_audit()')
const created=await create(partialSession,input,201)
await create(partialSession,input,409)
async function refresh(session,id,expected,csrf=true){
 const headers={cookie:session.cookie,origin:'http://127.0.0.1:5173'};if(csrf)headers['x-csrf-token']=session.csrf
 const r=await fetch(base+path+id+'/refresh-identity',{method:'POST',headers})
 let d=spec.paths['/api/v1/students/{id}/refresh-identity'].post.responses[String(r.status)];if(!d)throw Error('Undocumented refresh');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Refresh expected ${expected}, got ${r.status}`);return p
}
await refresh(partialSession,created.data.id,403,false)
await refresh(deniedSession,created.data.id,403)
sql("UPDATE academic_students SET name='Stale name',nis='OLD-NIS' WHERE external_member_id='SYNTHETIC-A'")
sql("CREATE FUNCTION fail_refresh_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$; CREATE TRIGGER fail_refresh BEFORE INSERT ON student_mutation_audit_events FOR EACH ROW EXECUTE FUNCTION fail_refresh_audit()")
await refresh(partialSession,created.data.id,503)
sql("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_students WHERE external_member_id='SYNTHETIC-A' AND name='Stale name') THEN RAISE EXCEPTION 'rollback failed'; END IF; END $$; DROP TRIGGER fail_refresh ON student_mutation_audit_events; DROP FUNCTION fail_refresh_audit()")
await refresh(partialSession,created.data.id,200)
sql("UPDATE academic_students SET external_member_id='SYNTHETIC-B' WHERE id='"+created.data.id+"'")
await refresh(partialSession,created.data.id,409)
sql("UPDATE academic_students SET external_member_id='SYNTHETIC-A' WHERE id='"+created.data.id+"'")
sql("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_students WHERE external_member_id='SYNTHETIC-A' AND name='Synthetic A' AND nis='NIS-A') THEN RAISE EXCEPTION 'refresh failed'; END IF; END $$")
const initialPlacement={date:'2098-01-01',dormitoryId:'00000000-0000-4000-8000-000000000301',classId:'00000000-0000-4000-8000-000000000501'}
const placeResponse=await fetch(base+path+created.data.id+'/placement',{method:'POST',headers:{cookie:partialSession.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json','x-csrf-token':partialSession.csrf},body:JSON.stringify(initialPlacement)})
if(placeResponse.status!==200)throw Error(`Initial class placement expected 200, got ${placeResponse.status}`)
const placementResult=await placeResponse.json(), placementSpec=spec.paths['/api/v1/students/{id}/placement'].post.responses['200'];if(!ajv.compile({...placementSpec.content['application/json'].schema,components:spec.components})(placementResult))throw Error('Placement contract')
const createdHistory=await check(template,path+created.data.id+'/history',200,partial)
if(createdHistory.data.length!==3 || !createdHistory.data.some(x=>x.kind==='class') || createdHistory.data.filter(x=>x.kind==='dormitory').length!==1)throw Error('initial placement history missing')
async function exitStudent(session,id,body,expected){
 const r=await fetch(base+path+id+'/exit',{method:'POST',headers:{cookie:session.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json','x-csrf-token':session.csrf},body:JSON.stringify(body)})
 let d=spec.paths['/api/v1/students/{id}/exit'].post.responses[String(r.status)];if(!d)throw Error('Undocumented exit');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Exit expected ${expected}, got ${r.status}`);return p
}
await exitStudent(partialSession,created.data.id,{exitType:'RESIGNED',exitDate:'2099-01-01'},400)
sql("CREATE FUNCTION fail_exit_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$; CREATE TRIGGER fail_exit BEFORE INSERT ON student_mutation_audit_events FOR EACH ROW EXECUTE FUNCTION fail_exit_audit()")
await exitStudent(partialSession,created.data.id,{exitType:'GRADUATED',exitDate:'2099-01-01'},503)
sql('DROP TRIGGER fail_exit ON student_mutation_audit_events; DROP FUNCTION fail_exit_audit()')
await exitStudent(partialSession,created.data.id,{exitType:'GRADUATED',exitDate:'2099-01-01'},200)
await exitStudent(partialSession,created.data.id,{exitType:'GRADUATED',exitDate:'2099-01-01'},409)
await check('/api/v1/students/{id}',path+created.data.id,200,partial)
const closed=await check(template,path+created.data.id+'/history',200,partial)
if(closed.data.length!==4||!closed.data.some(x=>x.kind==='lifecycle'&&x.status==='GRADUATED')||!closed.data.some(x=>x.kind==='dormitory'&&x.endTimeBasis==='ASIA_JAKARTA'))throw Error('exit history missing')
async function place(session,id,action,body,expected){
 const r=await fetch(base+path+id+'/'+action,{method:'POST',headers:{cookie:session.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json','x-csrf-token':session.csrf},body:JSON.stringify(body)})
 let d=spec.paths['/api/v1/students/{id}/'+action].post.responses[String(r.status)];if(!d)throw Error('Undocumented placement');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Placement expected ${expected}, got ${r.status}`);return p
}
const placement={date:'2099-01-02',dormitoryId:'00000000-0000-4000-8000-000000000301',classId:'00000000-0000-4000-8000-000000000501'}
await place(partialSession,created.data.id,'reactivate',placement,200)
await place(partialSession,created.data.id,'reactivate',placement,409)
const unassigned='00000000-0000-4000-8000-000000000604'
await place(partialSession,unassigned,'placement',placement,404)
sql("UPDATE identity_users SET all_dormitories=true WHERE username='allowed'")
await check('/api/v1/students/{id}',path+unassigned,200,full)
await check('/api/v1/students/{id}',path+'00000000-0000-4000-8000-000000000605',404,full)
const legacyHistory=await check(template,path+one+'/history',200,full)
if(!legacyHistory.data.some(x=>x.kind==='legacyExit' && x.startAt===null && x.reason==='Synthetic reason'))throw Error('legacy exit missing')
await place(fullSession,unassigned,'placement',{...placement,classId:'00000000-0000-4000-8000-000000000599'},404)
await place(fullSession,unassigned,'placement',placement,200)
await place(fullSession,unassigned,'placement',placement,409)
console.log('V0b history, create, exit, reactivation, placement and authorization contract passed.')
