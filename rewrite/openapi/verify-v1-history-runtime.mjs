import {readFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {parse} from 'yaml'
import Ajv from 'ajv/dist/2020.js'
const base=process.argv[2],container=process.argv[3]
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error('Loopback only')
const sql=q=>execFileSync('docker',['exec','-i',container,'psql','-U','sigap_test','-d','sigap_test','-v','ON_ERROR_STOP=1','-q'],{input:q,stdio:['pipe','ignore','pipe']})
const spec=parse(await readFile(new URL('./openapi.yaml',import.meta.url),'utf8'))
const ajv=new Ajv({strict:false,validateFormats:false})
async function login(username){const r=await fetch(base+'/api/v1/auth/login',{method:'POST',headers:{origin:'http://127.0.0.1:5173','content-type':'application/json'},body:JSON.stringify({username,password:'synthetic-only-password'})});if(r.status!==200)throw Error('login');return r.headers.get('set-cookie').split(';')[0]}
const full=await login('allowed'),partial=await login('partial'),denied=await login('denied')
sql(`INSERT INTO academic_teachers(id,user_id,name) VALUES('00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000001','Synthetic');
 INSERT INTO academic_schedule_slots(id,dormitory_id,slot_number,start_time,end_time) VALUES('00000000-0000-4000-8000-000000000820','00000000-0000-4000-8000-000000000301',1,'08:00','09:00');
 INSERT INTO academic_schedule_versions(id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,time_basis) VALUES('00000000-0000-4000-8000-000000000830','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000410','00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000820',0,true,'2020-01-01','LEGACY_UTC'),('00000000-0000-4000-8000-000000000831','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000410','00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000820',0,false,'2020-01-01','LEGACY_UTC');
 INSERT INTO academic_legacy_attendance_records(id,legacy_id,student_id,schedule_id,source_date,source_date_key,status,auto_from_permit,note,source_created_at,source_updated_at) VALUES('00000000-0000-4000-8000-000000000901','a1','00000000-0000-4000-8000-000000000610','00000000-0000-4000-8000-000000000830','2020-01-01','2020-01-01','SICK',true,'private synthetic note','2020-01-01','2020-01-01'),('00000000-0000-4000-8000-000000000902','a2','00000000-0000-4000-8000-000000000610','00000000-0000-4000-8000-000000000831','2020-01-01','2020-01-01','PRESENT',false,NULL,'2020-01-01','2020-01-01')`)
async function check(student,status,cookie,query=''){
 const path='/api/v1/students/{id}/attendance-history',r=await fetch(base+path.replace('{id}',student)+query,{headers:cookie?{cookie}:{}})
 let schema=spec.paths[path].get.responses[String(r.status)];if(!schema)throw Error('Undocumented status '+r.status);if(schema.$ref)schema=spec.components.responses[schema.$ref.split('/').pop()]
 const body=await r.json(),valid=ajv.compile({...schema.content['application/json'].schema,components:spec.components});if(!valid(body))throw Error(ajv.errorsText(valid.errors));if(r.status!==status)throw Error(`Expected ${status}, got ${r.status}`);if(JSON.stringify(body).includes('private synthetic note'))throw Error('Private note leaked');return body
}
const student='00000000-0000-4000-8000-000000000610'
await check(student,401)
await check(student,403,denied)
const data=await check(student,200,full)
if(data.data.length!==2||data.data.some(x=>!x.needsReconciliation)||data.meta.pagination.total!==2)throw Error('Historical duplicates not preserved')
const page=await check(student,200,partial,'?page=1&limit=1')
if(page.data.length!==1||page.meta.pagination.total!==2)throw Error('Pagination mismatch')
await check('00000000-0000-4000-8000-000000000605',404,full)
await check(student,400,full,'?limit=0')
sql(`INSERT INTO academic_legacy_attendance_import_snapshots(source_type,legacy_id,source_values) VALUES('student_attendance','a1','{"status":"SICK"}'::jsonb),('student_attendance','a2','{"status":"PRESENT"}'::jsonb);
 INSERT INTO access_user_overrides SELECT u.id,p.id,true FROM identity_users u CROSS JOIN access_permissions p WHERE u.username='allowed' AND p.resource='attendance' AND p.action='correct'`)
const loginResponse=await fetch(base+'/api/v1/auth/login',{method:'POST',headers:{origin:'http://127.0.0.1:5173','content-type':'application/json'},body:JSON.stringify({username:'allowed',password:'synthetic-only-password'})})
if(loginResponse.status!==200)throw Error('correction login')
const cookie=loginResponse.headers.get('set-cookie').split(';')[0],csrf=(await loginResponse.json()).data.csrfToken
const listPath='/api/v1/attendance/correction-records',list=await fetch(base+listPath+'?classId=00000000-0000-4000-8000-000000000501&date=2020-01-01',{headers:{cookie}})
const listBody=await list.json(),listSchema=spec.paths[listPath].get.responses[String(list.status)]
if(list.status!==200||!ajv.compile({...listSchema.content['application/json'].schema,components:spec.components})(listBody)||listBody.data.length!==2||listBody.data.some(x=>x.source!=='LEGACY'||!x.needsReconciliation))throw Error('Legacy correction list mismatch')
const path='/api/v1/attendance/records/{id}',record='00000000-0000-4000-8000-000000000901'
async function correct(expected){const response=await fetch(base+path.replace('{id}',record),{method:'PATCH',headers:{origin:'http://127.0.0.1:5173','content-type':'application/json',cookie,'x-csrf-token':csrf},body:JSON.stringify({expectedRevision:0,status:'PERMIT',reason:'Synthetic correction'})});let schema=spec.paths[path].patch.responses[String(response.status)];if(!schema)throw Error('Undocumented correction status');if(schema.$ref)schema=spec.components.responses[schema.$ref.split('/').pop()];const body=await response.json();if(response.status!==expected||!ajv.compile({...schema.content['application/json'].schema,components:spec.components})(body))throw Error('Legacy correction contract mismatch')}
await correct(200)
await correct(409)
const corrected=await check(student,200,full)
const correctedItem=corrected.data.find(x=>x.id===record)
if(correctedItem.status!=='PERMIT'||correctedItem.sourceStatus!=='SICK'||correctedItem.revision!==1||!correctedItem.needsReconciliation)throw Error('Legacy source or duplicate changed')
sql(`DO $$ BEGIN IF (SELECT count(*) FROM academic_legacy_attendance_corrections)<>1 OR (SELECT count(*) FROM academic_legacy_attendance_records)<>2 THEN RAISE EXCEPTION 'Legacy correction history mismatch'; END IF; END $$;`)

console.log('V1 attendance history API: OpenAPI, authentication, scope, pagination, duplicates and redaction passed.')
