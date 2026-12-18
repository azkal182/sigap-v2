import {readFile} from 'node:fs/promises'
import Ajv from 'ajv/dist/2020.js'
import {parse} from 'yaml'
import {execFileSync} from 'node:child_process'
const base=process.argv[2],container=process.argv[3]
function sql(q){execFileSync('docker',['exec','-i',container,'psql','-U','sigap_test','-d','sigap_test','-v','ON_ERROR_STOP=1','-q'],{input:q,stdio:['pipe','ignore','pipe']})}
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error('Loopback only')
const spec=parse(await readFile(new URL('./openapi.yaml',import.meta.url),'utf8'))
const ajv=new Ajv({strict:false,validateFormats:false})
async function login(username){const r=await fetch(base+'/api/v1/auth/login',{method:'POST',headers:{origin:'http://127.0.0.1:5173','content-type':'application/json'},body:JSON.stringify({username,password:'synthetic-only-password'})});if(r.status!==200)throw Error('login');return {cookie:r.headers.get('set-cookie').split(';')[0],csrf:(await r.json()).data.csrfToken}}
async function check(path,expected,cookie){
 const r=await fetch(base+path,{headers:cookie?{cookie}:{}});let d=spec.paths['/api/v1/dormitories'].get.responses[String(r.status)]
 if(!d)throw Error(`Undocumented response ${r.status}`);if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),validate=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!validate(p))throw Error(ajv.errorsText(validate.errors));if(r.status!==expected)throw Error(`Expected ${expected}, got ${r.status}`);return p
}
const fullSession=await login('allowed'),partialSession=await login('partial'),deniedSession=await login('denied')
const full=fullSession.cookie,partial=partialSession.cookie,denied=deniedSession.cookie
await check('/api/v1/dormitories',401)
await check('/api/v1/dormitories',403,denied)
await check('/api/v1/dormitories?limit=0',400,partial)
await check('/api/v1/dormitories?groupScope=UNKNOWN',400,partial)
const only=await check('/api/v1/dormitories',200,partial)
if(only.data.length!==1||only.data[0].groupScope!=='PUTRA'||only.meta.pagination.total!==1||only.data[0].trackCount!==1||only.data[0].activeClassCount!==3||only.data[0].activeStudentCount!==4)throw Error('Scope leak or summary count mismatch')
const putriOnly=await check('/api/v1/dormitories?groupScope=PUTRI',200,full)
if(putriOnly.meta.pagination.total!==1||putriOnly.data[0].groupScope!=='PUTRI')throw Error('Group filter failed')
const all=await check('/api/v1/dormitories?limit=1&page=2',200,full)
if(all.data.length!==1||all.meta.pagination.total!==3||all.meta.pagination.totalPages!==3)throw Error('Pagination failed')
const filtered=await check('/api/v1/dormitories?search=synthetic%20b',200,full)
if(filtered.meta.pagination.total!==1||filtered.data[0].groupScope!=='PUTRI')throw Error('Search failed')
async function create(session,body,expected,csrf=true){
 const headers={cookie:session.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json'};if(csrf)headers['x-csrf-token']=session.csrf
 const r=await fetch(base+'/api/v1/dormitories',{method:'POST',headers,body:JSON.stringify(body)});let d=spec.paths['/api/v1/dormitories'].post.responses[String(r.status)];if(!d)throw Error('Undocumented create status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),validate=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!validate(p))throw Error(ajv.errorsText(validate.errors));if(r.status!==expected)throw Error(`create expected ${expected}, got ${r.status}`);return {p,location:r.headers.get('location')}
}
const structurePath='/api/v1/dormitories/00000000-0000-4000-8000-000000000301/structure'
const structureResponse=await fetch(base+structurePath,{headers:{cookie:partial}}),structure=await structureResponse.json()
const validateStructure=ajv.compile({...spec.paths['/api/v1/dormitories/{id}/structure'].get.responses['200'].content['application/json'].schema,components:spec.components})
if(structureResponse.status!==200||!validateStructure(structure)||structure.data.tracks.length!==1||structure.data.tracks[0].subjects.length!==1||structure.data.tracks[0].sks[0].invalidInterval!==true)throw Error('Structure response mismatch')
const inaccessibleStructure=await fetch(base+'/api/v1/dormitories/00000000-0000-4000-8000-000000000302/structure',{headers:{cookie:partial}});if(inaccessibleStructure.status!==404)throw Error('Structure scope leak')
const input={name:'Synthetic New',groupScope:'PUTRA',level:2}
await create(fullSession,input,403,false)
await create(deniedSession,input,403)
await create(partialSession,input,403)
await create(fullSession,{...input,groupScope:'UNKNOWN'},400)
await create(fullSession,{...input,level:0},400)
sql("CREATE FUNCTION fail_academic_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$; CREATE TRIGGER fail_academic BEFORE INSERT ON academic_structure_audit_events FOR EACH ROW EXECUTE FUNCTION fail_academic_audit()")
await create(fullSession,input,503)
sql("DROP TRIGGER fail_academic ON academic_structure_audit_events; DROP FUNCTION fail_academic_audit(); DO $$ BEGIN IF EXISTS(SELECT 1 FROM academic_dormitories WHERE name='Synthetic New') THEN RAISE EXCEPTION 'rollback failed'; END IF; END $$")
const created=await create(fullSession,input,201)
await create(fullSession,{...input,name:'  synthetic new  '},409)
const ordered=await check('/api/v1/dormitories?groupScope=PUTRA',200,full)
if(ordered.data[0].id!==created.p.data.id)throw Error('Level-first dormitory ordering failed')
if(created.location!='/api/v1/dormitories/'+created.p.data.id)throw Error('Location incorrect')
const detail=await fetch(base+created.location,{headers:{cookie:full}}),data=await detail.json()
const validate=ajv.compile({...spec.paths['/api/v1/dormitories/{id}'].get.responses['200'].content['application/json'].schema,components:spec.components})
if(detail.status!==200||!validate(data)||data.data.groupScope!=='PUTRA')throw Error('Detail contract failed')
const deniedDetail=await fetch(base+created.location,{headers:{cookie:partial}});if(deniedDetail.status!==404)throw Error('Out-of-scope detail visible')
async function update(session,id,body,expected,csrf=true){
 const headers={cookie:session.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json'};if(csrf)headers['x-csrf-token']=session.csrf
 const r=await fetch(base+'/api/v1/dormitories/'+id,{method:'PATCH',headers,body:JSON.stringify(body)});let d=spec.paths['/api/v1/dormitories/{id}'].patch.responses[String(r.status)];if(!d)throw Error('Undocumented update status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`update expected ${expected}, got ${r.status}`)
}
await update(fullSession,created.p.data.id,{name:'Renamed Synthetic',level:3},403,false)
await update(partialSession,created.p.data.id,{name:'Renamed Synthetic',level:3},404)
await update(fullSession,created.p.data.id,{name:' ',level:3},400)
await update(fullSession,created.p.data.id,{name:'Renamed Synthetic',level:0},400)
await update(fullSession,created.p.data.id,{name:'Synthetic A',level:3},409)
sql("CREATE FUNCTION fail_academic_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$; CREATE TRIGGER fail_academic BEFORE INSERT ON academic_structure_audit_events FOR EACH ROW EXECUTE FUNCTION fail_academic_update()")
await update(fullSession,created.p.data.id,{name:'Renamed Synthetic',level:3},503)
sql("DROP TRIGGER fail_academic ON academic_structure_audit_events; DROP FUNCTION fail_academic_update(); DO $$ BEGIN IF EXISTS(SELECT 1 FROM academic_dormitories WHERE name='Renamed Synthetic') THEN RAISE EXCEPTION 'rollback failed'; END IF; END $$")
await update(fullSession,created.p.data.id,{name:'Renamed Synthetic',level:3},200)
const updated=await (await fetch(base+created.location,{headers:{cookie:full}})).json();if(updated.data.name!=='Renamed Synthetic'||updated.data.level!==3)throw Error('Update failed')
async function transfer(session,body,expected,csrf=true,promote=false){
 const headers={cookie:session.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json'};if(csrf)headers['x-csrf-token']=session.csrf
 const path=promote?'/api/v1/enrollments/promote':'/api/v1/enrollments/transfer';const r=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});let d=spec.paths[path].post.responses[String(r.status)];if(!d)throw Error('Undocumented transfer');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`transfer expected ${expected}, got ${r.status}`)
}
const one='00000000-0000-4000-8000-000000000610',two='00000000-0000-4000-8000-000000000611',bad='00000000-0000-4000-8000-000000000612',target='00000000-0000-4000-8000-000000000502'
const move={studentIds:[one,two],targetClassId:target,date:'2022-01-01'}
await transfer(partialSession,move,403,false)
await transfer(partialSession,{...move,studentIds:[one,one]},400)
await transfer(partialSession,{...move,targetClassId:'00000000-0000-4000-8000-000000000503'},404)
await transfer(partialSession,{...move,studentIds:[one,bad]},409)
sql("DO $$ BEGIN IF EXISTS(SELECT 1 FROM academic_students WHERE nis IN ('transfer-1','transfer-2') AND class_id='00000000-0000-4000-8000-000000000502') THEN RAISE EXCEPTION 'batch not atomic'; END IF; END $$")
sql("CREATE FUNCTION fail_transfer_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$; CREATE TRIGGER fail_transfer BEFORE INSERT ON academic_structure_audit_events FOR EACH ROW EXECUTE FUNCTION fail_transfer_audit()")
await transfer(partialSession,move,503)
sql("DROP TRIGGER fail_transfer ON academic_structure_audit_events; DROP FUNCTION fail_transfer_audit(); DO $$ BEGIN IF EXISTS(SELECT 1 FROM academic_students WHERE nis IN ('transfer-1','transfer-2') AND class_id='00000000-0000-4000-8000-000000000502') THEN RAISE EXCEPTION 'audit rollback failed'; END IF; END $$")
await transfer(partialSession,move,200)
sql("DO $$ BEGIN IF (SELECT count(*) FROM academic_students WHERE nis IN ('transfer-1','transfer-2') AND class_id='00000000-0000-4000-8000-000000000502')<>2 OR (SELECT count(*) FROM academic_student_class_history WHERE student_id IN ('00000000-0000-4000-8000-000000000610','00000000-0000-4000-8000-000000000611') AND status='TRANSFERRED')<>2 THEN RAISE EXCEPTION 'transfer mismatch'; END IF; END $$")
const promotion={studentIds:[two],targetClassId:'00000000-0000-4000-8000-000000000504',date:'2023-01-01'}
await transfer(fullSession,promotion,409)
await transfer(fullSession,promotion,200,true,true)
sql("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_student_class_history WHERE student_id='00000000-0000-4000-8000-000000000611' AND class_id='00000000-0000-4000-8000-000000000502' AND status='GRADUATED') THEN RAISE EXCEPTION 'promotion history mismatch'; END IF; END $$")
await transfer(fullSession,{studentIds:[one],targetClassId:'00000000-0000-4000-8000-000000000503',date:'2023-01-01'},200)
sql("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_students WHERE nis='transfer-1' AND dormitory_id='00000000-0000-4000-8000-000000000303') OR (SELECT count(*) FROM academic_student_dormitory_history WHERE student_id='00000000-0000-4000-8000-000000000610' AND status='TRANSFERRED')<>1 OR (SELECT count(*) FROM academic_student_dormitory_history WHERE student_id='00000000-0000-4000-8000-000000000610' AND status='ACTIVE')<>1 THEN RAISE EXCEPTION 'dormitory transfer mismatch'; END IF; END $$")
async function moveDorm(session,body,expected){
 const r=await fetch(base+'/api/v1/enrollments/move-dormitory',{method:'POST',headers:{cookie:session.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json','x-csrf-token':session.csrf},body:JSON.stringify(body)});let d=spec.paths['/api/v1/enrollments/move-dormitory'].post.responses[String(r.status)];if(!d)throw Error('Undocumented dorm move');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`dorm move expected ${expected}, got ${r.status}`)
}
const dormMove={studentIds:[two,'00000000-0000-4000-8000-000000000613'],targetDormitoryId:'00000000-0000-4000-8000-000000000303',date:'2024-01-01'}
await moveDorm(partialSession,dormMove,404)
await moveDorm(fullSession,dormMove,200)
sql("DO $$ BEGIN IF (SELECT count(*) FROM academic_students WHERE nis IN ('transfer-2','transfer-4') AND class_id IS NULL AND dormitory_id='00000000-0000-4000-8000-000000000303')<>2 OR NOT EXISTS(SELECT 1 FROM academic_student_class_history WHERE student_id='00000000-0000-4000-8000-000000000611' AND class_id='00000000-0000-4000-8000-000000000504' AND status='GRADUATED') THEN RAISE EXCEPTION 'dorm move mismatch'; END IF; END $$")
async function shared(session,kind,id,body,expected){
 const headers={cookie:session.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json','x-csrf-token':session.csrf}
 const path='/api/v1/'+kind+'/'+id,r=await fetch(base+path,{method:'PATCH',headers,body:JSON.stringify(body)});let d=spec.paths['/api/v1/'+kind+'/{id}'].patch.responses[String(r.status)];if(!d)throw Error('Undocumented shared status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`shared expected ${expected}, got ${r.status}`)
}
const sharedTrack='00000000-0000-4000-8000-000000000401',sharedSubject='00000000-0000-4000-8000-000000000410'
await shared(partialSession,'tracks',sharedTrack,{name:'New track',targetDays:12},404)
await shared(partialSession,'subjects',sharedSubject,{name:'New subject'},404)
await shared(fullSession,'tracks',sharedTrack,{name:'New track',targetDays:-1},400)
sql("CREATE FUNCTION fail_shared_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$; CREATE TRIGGER fail_shared BEFORE INSERT ON academic_structure_audit_events FOR EACH ROW EXECUTE FUNCTION fail_shared_audit()")
await shared(fullSession,'tracks',sharedTrack,{name:'New track',targetDays:12},503)
sql("DROP TRIGGER fail_shared ON academic_structure_audit_events; DROP FUNCTION fail_shared_audit(); DO $$ BEGIN IF EXISTS(SELECT 1 FROM academic_tracks WHERE name='New track') THEN RAISE EXCEPTION 'rollback failed'; END IF; END $$")
await shared(fullSession,'tracks',sharedTrack,{name:'New track',targetDays:12},200)
await shared(fullSession,'subjects',sharedSubject,{name:'New subject'},200)
async function createResource(session,template,path,body,expected){
 const headers={cookie:session.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json','x-csrf-token':session.csrf}
 const r=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});let d=spec.paths[template].post.responses[String(r.status)];if(!d)throw Error('Undocumented create resource');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`resource expected ${expected}, got ${r.status}`);return p
}
const a='00000000-0000-4000-8000-000000000301',c='00000000-0000-4000-8000-000000000303'
await createResource(partialSession,'/api/v1/dormitories/{id}/tracks',`/api/v1/dormitories/${c}/tracks`,{name:'No scope',targetDays:10,level:1},404)
await createResource(partialSession,'/api/v1/tracks/{id}/subjects',`/api/v1/tracks/${sharedTrack}/subjects`,{name:'No scope'},404)
const newTrack=await createResource(partialSession,'/api/v1/dormitories/{id}/tracks',`/api/v1/dormitories/${a}/tracks`,{name:'New fan',targetDays:10,level:1},201)
sql("INSERT INTO academic_teachers(id,user_id,name,active) VALUES ('00000000-0000-4000-8000-000000000751','00000000-0000-4000-8000-000000000002','Synthetic Homeroom One',true); INSERT INTO academic_teacher_dormitories(teacher_id,dormitory_id) VALUES ('00000000-0000-4000-8000-000000000751','00000000-0000-4000-8000-000000000301');")
const hrClass=await createResource(partialSession,'/api/v1/dormitories/{id}/classes',`/api/v1/dormitories/${a}/classes`,{name:'Class With Homeroom',trackId:newTrack.data.id,teacherName:null,homeroomTeacherId:'00000000-0000-4000-8000-000000000751'},201)
await createResource(partialSession,'/api/v1/dormitories/{id}/classes',`/api/v1/dormitories/${a}/classes`,{name:'Class Conflict Homeroom',trackId:newTrack.data.id,teacherName:null,homeroomTeacherId:'00000000-0000-4000-8000-000000000751'},409)
await shared(partialSession,'classes',hrClass.data.id,{name:'Class With Homeroom',teacherName:null,active:true,homeroomTeacherId:null},200)
await shared(partialSession,'classes',hrClass.data.id,{name:'Class With Homeroom',teacherName:null,active:false},200)
const newClass=await createResource(partialSession,'/api/v1/dormitories/{id}/classes',`/api/v1/dormitories/${a}/classes`,{name:'New class',trackId:newTrack.data.id,teacherName:'Synthetic'},201)
await shared(partialSession,'classes',newClass.data.id,{name:'Class Reassigned Homeroom',teacherName:'Synthetic',active:true,homeroomTeacherId:'00000000-0000-4000-8000-000000000751'},200)
await shared(partialSession,'classes',newClass.data.id,{name:'Archived class',teacherName:null,active:false},200)
sql("DO $$ BEGIN IF EXISTS(SELECT 1 FROM academic_class_homeroom_assignments WHERE class_id IN ('"+hrClass.data.id+"','"+newClass.data.id+"') AND valid_to IS NULL) THEN RAISE EXCEPTION 'homeroom should be closed on deactivate'; END IF; END $$")
await shared(fullSession,'classes','00000000-0000-4000-8000-000000000501',{name:'Synthetic class',teacherName:null,active:false},409)
await createResource(partialSession,'/api/v1/tracks/{id}/subjects',`/api/v1/tracks/${newTrack.data.id}/subjects`,{name:'New subject own'},201)
sql("CREATE FUNCTION fail_create_resource() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$; CREATE TRIGGER fail_resource BEFORE INSERT ON academic_structure_audit_events FOR EACH ROW EXECUTE FUNCTION fail_create_resource()")
await createResource(partialSession,'/api/v1/dormitories/{id}/tracks',`/api/v1/dormitories/${a}/tracks`,{name:'Rollback fan',targetDays:10,level:1},503)
sql("DROP TRIGGER fail_resource ON academic_structure_audit_events; DROP FUNCTION fail_create_resource(); DO $$ BEGIN IF EXISTS(SELECT 1 FROM academic_tracks WHERE name='Rollback fan') THEN RAISE EXCEPTION 'rollback failed'; END IF; END $$")
async function link(session,dorm,track,method,expected,level=1){
 const headers={cookie:session.cookie,origin:'http://127.0.0.1:5173','x-csrf-token':session.csrf};let body
 if(method==='POST'||method==='PATCH'){headers['content-type']='application/json';body=JSON.stringify({level})}
 const template='/api/v1/dormitories/{id}/tracks/{trackId}',r=await fetch(base+`/api/v1/dormitories/${dorm}/tracks/${track}`,{method,headers,body});let d=spec.paths[template][method.toLowerCase()].responses[String(r.status)];if(!d)throw Error('Undocumented link status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`link expected ${expected}, got ${r.status}`)
}
const availDenied=await fetch(base+`/api/v1/dormitories/${c}/available-tracks`,{headers:{cookie:partial}});if(availDenied.status!==404)throw Error('Available tracks scope leak')
const availNone=await fetch(base+`/api/v1/dormitories/${a}/available-tracks`,{headers:{cookie:denied}});if(availNone.status!==404)throw Error('Available tracks perm leak')
const availBeforeRes=await fetch(base+`/api/v1/dormitories/${c}/available-tracks`,{headers:{cookie:full}}),availBefore=await availBeforeRes.json()
const validateAvail=ajv.compile({...spec.paths['/api/v1/dormitories/{id}/available-tracks'].get.responses['200'].content['application/json'].schema,components:spec.components})
if(availBeforeRes.status!==200||!validateAvail(availBefore)||!availBefore.data.some(t=>t.id===newTrack.data.id))throw Error('Available tracks missing candidate track')
await link(partialSession,c,newTrack.data.id,'POST',404)
await link(fullSession,c,newTrack.data.id,'POST',200)
const availAfter=await (await fetch(base+`/api/v1/dormitories/${c}/available-tracks`,{headers:{cookie:full}})).json()
if(availAfter.data.some(t=>t.id===newTrack.data.id))throw Error('Available tracks still lists attached track')
await shared(partialSession,'tracks',newTrack.data.id,{name:'New fan changed',targetDays:12},404)
await link(fullSession,a,newTrack.data.id,'DELETE',409)
await link(fullSession,c,newTrack.data.id,'DELETE',200)
await link(fullSession,a,newTrack.data.id,'PATCH',200,2)
sql("DO $$ BEGIN IF (SELECT level FROM academic_dormitory_tracks WHERE track_id='"+newTrack.data.id+"' AND dormitory_id='00000000-0000-4000-8000-000000000301')<>2 THEN RAISE EXCEPTION 'reorder failed'; END IF; END $$")
const sksInput={name:'Synthetic new SKS',passingGrade:75,validFrom:'2026-01-01',validTo:null}
await createResource(partialSession,'/api/v1/tracks/{id}/sks',`/api/v1/tracks/${sharedTrack}/sks`,sksInput,404)
await createResource(fullSession,'/api/v1/tracks/{id}/sks',`/api/v1/tracks/${sharedTrack}/sks`,{...sksInput,passingGrade:101},400)
const createdSks=await createResource(partialSession,'/api/v1/tracks/{id}/sks',`/api/v1/tracks/${newTrack.data.id}/sks`,sksInput,201)
const versionInput={name:'Synthetic revised SKS',passingGrade:80,validFrom:'2027-01-01'}
await createResource(fullSession,'/api/v1/sks/{id}/versions','/api/v1/sks/00000000-0000-4000-8000-000000000420/versions',versionInput,409)
await createResource(partialSession,'/api/v1/sks/{id}/versions',`/api/v1/sks/${createdSks.data.id}/versions`,{...versionInput,validFrom:'2026-01-01'},409)
const version=await createResource(partialSession,'/api/v1/sks/{id}/versions',`/api/v1/sks/${createdSks.data.id}/versions`,versionInput,201)
sql("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_sks_versions WHERE id='"+createdSks.data.id+"' AND valid_to='2026-12-31 23:59:59.999999'::timestamp) OR NOT EXISTS(SELECT 1 FROM academic_sks_versions WHERE id='"+version.data.id+"' AND valid_from='2027-01-01'::timestamp) THEN RAISE EXCEPTION 'version periods mismatch'; END IF; END $$")
async function archive(session,id,expected){const r=await fetch(base+'/api/v1/sks/'+id,{method:'DELETE',headers:{cookie:session.cookie,origin:'http://127.0.0.1:5173','x-csrf-token':session.csrf}});let d=spec.paths['/api/v1/sks/{id}'].delete.responses[String(r.status)];if(!d)throw Error('Undocumented archive');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()];const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`archive expected ${expected}, got ${r.status}`)}
await archive(partialSession,'00000000-0000-4000-8000-000000000420',404)
const heldSibling=await createResource(partialSession,'/api/v1/tracks/{id}/sks',`/api/v1/tracks/${newTrack.data.id}/sks`,{...sksInput,name:'Synthetic legacy group'},201)
sql("INSERT INTO academic_sks_versions(id,legacy_id,track_id,name,sks_key,valid_from,deleted_at,deleted_time_basis,time_basis) SELECT gen_random_uuid(),'synthetic-legacy-sibling',track_id,'Synthetic sibling',sks_key,'2020-01-01','2021-01-01','LEGACY_UNKNOWN','LEGACY_UNKNOWN' FROM academic_sks_versions WHERE id='"+heldSibling.data.id+"'")
await createResource(partialSession,'/api/v1/sks/{id}/versions',`/api/v1/sks/${heldSibling.data.id}/versions`,versionInput,409)
const raceSks=await createResource(partialSession,'/api/v1/tracks/{id}/sks',`/api/v1/tracks/${newTrack.data.id}/sks`,{...sksInput,name:'Synthetic race SKS'},201)
const raceHeaders={cookie:partialSession.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json','x-csrf-token':partialSession.csrf}
const race=await Promise.all([1,2].map(()=>fetch(base+`/api/v1/sks/${raceSks.data.id}/versions`,{method:'POST',headers:raceHeaders,body:JSON.stringify(versionInput)})))
if(race.map(r=>r.status).sort().join(',')!=='201,409')throw Error('Concurrent SKS version claim failed')
await archive(partialSession,version.data.id,200)
sql("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_sks_versions WHERE id='"+version.data.id+"' AND deleted_at IS NOT NULL AND deleted_time_basis='ASIA_JAKARTA') THEN RAISE EXCEPTION 'archive mismatch'; END IF; END $$")
const heldPath='/api/v1/sks/reconciliation'
const heldForbidden=await fetch(base+heldPath,{headers:{cookie:partial}});if(heldForbidden.status!==403)throw Error('Reconciliation scope leak')
const heldResponse=await fetch(base+heldPath,{headers:{cookie:full}}),held=await heldResponse.json()
const validateHeld=ajv.compile({...spec.paths[heldPath].get.responses['200'].content['application/json'].schema,components:spec.components})
if(heldResponse.status!==200||!validateHeld(held)||!held.data.some(x=>x.id==='00000000-0000-4000-8000-000000000420'&&x.invalidInterval))throw Error('SKS reconciliation missing')
const auditResponse=await fetch(base+'/api/v1/audit-events?action=track.create',{headers:{cookie:full}}),auditBody=await auditResponse.json()
const validateAudit=ajv.compile({...spec.paths['/api/v1/audit-events'].get.responses['200'].content['application/json'].schema,components:spec.components})
if(auditResponse.status!==200||!validateAudit(auditBody)||!auditBody.data.some(e=>e.action==='track.create'&&e.outcome==='success'))throw Error('Academic audit not visible')
console.log('V0c dormitory, shared scope, academic creation, batch transfer and atomic audit/OpenAPI contract passed.')
