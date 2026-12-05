import {readFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {parse} from 'yaml'
import Ajv from 'ajv/dist/2020.js'
const base=process.argv[2],container=process.argv[3]
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error('Loopback only')
const sql=q=>execFileSync('docker',['exec','-i',container,'psql','-U','sigap_test','-d','sigap_test','-v','ON_ERROR_STOP=1','-q'],{input:q,stdio:['pipe','ignore','pipe']})
const spec=parse(await readFile(new URL('./openapi.yaml',import.meta.url),'utf8'))
const ajv=new Ajv({strict:false,validateFormats:false})
async function login(username){const r=await fetch(base+'/api/v1/auth/login',{method:'POST',headers:{origin:'http://127.0.0.1:5173','content-type':'application/json'},body:JSON.stringify({username,password:'synthetic-only-password'})});if(r.status!==200)throw Error('login');return {cookie:r.headers.get('set-cookie').split(';')[0],csrf:(await r.json()).data.csrfToken}}
const full=await login('allowed'),partial=await login('partial'),denied=await login('denied')
const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
const day=new Date(date+'T00:00:00Z').getUTCDay()
sql(`INSERT INTO access_user_overrides SELECT u.id,p.id,true FROM identity_users u CROSS JOIN access_permissions p WHERE u.username IN ('allowed','partial') AND p.resource='attendance' AND p.action IN ('create','view');
 INSERT INTO academic_teachers(id,user_id,name) VALUES('00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000001','Synthetic Primary'),('00000000-0000-4000-8000-000000000802','00000000-0000-4000-8000-000000000002','Synthetic Substitute');
 INSERT INTO academic_teacher_substitute_pairs(id,primary_teacher_id,substitute_teacher_id,valid_from) VALUES('00000000-0000-4000-8000-000000000840','00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000802',now()-interval '1 day');
 INSERT INTO academic_schedule_slots(id,dormitory_id,slot_number,start_time,end_time) VALUES('00000000-0000-4000-8000-000000000820','00000000-0000-4000-8000-000000000301',1,'08:00','09:00');
 INSERT INTO academic_schedule_versions(id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,time_basis) VALUES('00000000-0000-4000-8000-000000000830','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000410','00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000820',${day},true,'2020-01-01','LEGACY_UTC')`)
const body={scheduleId:'00000000-0000-4000-8000-000000000830',date,idempotencyKey:randomUUID(),records:['610','611','612'].map(n=>({studentId:'00000000-0000-4000-8000-000000000'+n,status:'PRESENT'}))}
async function send(session,payload) {
 const r=await fetch(base+'/api/v1/attendance',{method:'POST',headers:{origin:'http://127.0.0.1:5173','content-type':'application/json',cookie:session.cookie,'x-csrf-token':session.csrf},body:JSON.stringify(payload)})
 let schema=spec.paths['/api/v1/attendance'].post.responses[String(r.status)]; if(!schema) throw Error(`Undocumented ${r.status}`);if(schema.$ref)schema=spec.components.responses[schema.$ref.split('/').pop()]
 const data=await r.json();if(r.headers.get('x-request-id')!==data.meta.requestId)throw Error('Request ID mismatch');const valid=ajv.compile({...schema.content['application/json'].schema,components:spec.components});if(!valid(data))throw Error(ajv.errorsText(valid.errors));return {status:r.status,body:data}
}
async function preview(session,expected) {
 const url=base+'/api/v1/attendance/preview?scheduleId='+body.scheduleId+'&date='+date
 const r=await fetch(url,{headers:session?{cookie:session.cookie}:{}}), parsed=await r.json();if(r.headers.get('x-request-id')!==parsed.meta.requestId)throw Error('Request ID mismatch')
 let schema=spec.paths['/api/v1/attendance/preview'].get.responses[String(r.status)]
 if(!schema)throw Error('Undocumented preview status '+r.status)
 if(schema.$ref)schema=spec.components.responses[schema.$ref.split('/').pop()]
 const valid=ajv.compile({...schema.content['application/json'].schema,components:spec.components})
 if(!valid(parsed))throw Error(ajv.errorsText(valid.errors));if(r.status!==expected)throw Error(`Preview expected ${expected}, got ${r.status}`)
 return parsed
}
await preview(null,401)
await preview(denied,403)
sql(`INSERT INTO access_user_overrides SELECT u.id,p.id,true FROM identity_users u CROSS JOIN access_permissions p WHERE u.username='allowed' AND p.resource='attendance' AND p.action='monitor'`)
async function monitor(session,expected){
 const path='/api/v1/attendance/monitor',r=await fetch(base+path,{headers:session?{cookie:session.cookie}:{}}),parsed=await r.json();if(r.headers.get('x-request-id')!==parsed.meta.requestId)throw Error('Request ID mismatch')
 let schema=spec.paths[path].get.responses[String(r.status)];if(!schema)throw Error('Undocumented monitor status '+r.status);if(schema.$ref)schema=spec.components.responses[schema.$ref.split('/').pop()]
 const valid=ajv.compile({...schema.content['application/json'].schema,components:spec.components});if(!valid(parsed))throw Error(ajv.errorsText(valid.errors));if(r.status!==expected)throw Error(`Monitor expected ${expected}, got ${r.status}`);return parsed
}
await monitor(null,401)
await monitor(partial,403)
if((await monitor(full,200)).data[0]?.state!=='OPEN')throw Error('Monitor open state mismatch')
const before=await preview(full,200)
if(before.data.alreadySubmitted||before.data.records.length!==3||before.data.records.some(x=>x.status!==null))throw Error('Invalid initial preview')
sql(`INSERT INTO academic_legacy_permits(id,legacy_id,student_id,created_by_user_id,start_at,end_at,allowed_slots,status,reason,source_created_at,source_updated_at,time_basis) VALUES
 ('00000000-0000-4000-8000-000000000851','p1','00000000-0000-4000-8000-000000000610','00000000-0000-4000-8000-000000000001',now() AT TIME ZONE 'UTC'-interval '1 day',NULL,'{}','SICK','synthetic private reason',now(),now(),'LEGACY_UTC'),
 ('00000000-0000-4000-8000-000000000852','p2','00000000-0000-4000-8000-000000000611','00000000-0000-4000-8000-000000000001',now() AT TIME ZONE 'UTC'-interval '1 day',NULL,'{1}','SICK','synthetic private reason',now(),now(),'LEGACY_UTC'),
 ('00000000-0000-4000-8000-000000000853','p3','00000000-0000-4000-8000-000000000611','00000000-0000-4000-8000-000000000001',now() AT TIME ZONE 'UTC'-interval '1 day',NULL,'{1}','PERMIT','synthetic private reason',now(),now(),'LEGACY_UTC'),
 ('00000000-0000-4000-8000-000000000854','p4','00000000-0000-4000-8000-000000000612','00000000-0000-4000-8000-000000000001',now() AT TIME ZONE 'UTC'-interval '1 day',NULL,'{2}','PERMIT','synthetic private reason',now(),now(),'LEGACY_UTC')`)
const defaults=await preview(full,200), byStudent=new Map(defaults.data.records.map(x=>[x.studentId,x]))
if(byStudent.get(body.records[0].studentId).status!=='SICK'||byStudent.get(body.records[0].studentId).defaultSource!=='LEGACY_PERMIT'||!byStudent.get(body.records[1].studentId).permitConflict||byStudent.get(body.records[1].studentId).status!==null||byStudent.get(body.records[2].studentId).status!==null||JSON.stringify(defaults).includes('synthetic private reason'))throw Error('Legacy permit defaults or redaction mismatch')
// Legacy conflicts require reconciliation; never accept an ambiguous lesson.
sql(`INSERT INTO academic_schedule_slots(id,dormitory_id,slot_number,start_time,end_time) VALUES('00000000-0000-4000-8000-000000000823','00000000-0000-4000-8000-000000000301',9,'08:30','09:30');
 INSERT INTO academic_schedule_versions(id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,time_basis) VALUES('00000000-0000-4000-8000-000000000834','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000410','00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000823',${day},true,'2020-01-01','LEGACY_UTC'); UPDATE academic_schedule_versions SET valid_to='2020-01-02' WHERE id='00000000-0000-4000-8000-000000000834'`)
await preview(full,200)
if((await monitor(full,200)).data[0]?.state!=='OPEN')throw Error('Expired schedule caused a false conflict')
sql(`UPDATE academic_schedule_versions SET valid_to=NULL WHERE id='00000000-0000-4000-8000-000000000834'`)
await preview(full,404)
if((await send(full,{...body,idempotencyKey:randomUUID()})).status!==404)throw Error('Overlapping schedule accepted')
if(!(await monitor(full,200)).data.some(x=>x.state==='NEEDS_RECONCILIATION'))throw Error('Conflict not indicated by monitor')
sql(`DELETE FROM academic_schedule_versions WHERE id='00000000-0000-4000-8000-000000000834'; DELETE FROM academic_schedule_slots WHERE id='00000000-0000-4000-8000-000000000823'`)
if((await send(denied,body)).status!==403)throw Error('Permission not enforced')
if((await send(full,{...body,records:[]})).status!==400)throw Error('Empty attendance accepted')
const previousDay=new Date(new Date(date+'T00:00:00Z').getTime()-86400000).toISOString().slice(0,10)
if((await send(full,{...body,date:previousDay,idempotencyKey:randomUUID()})).status!==404)throw Error('Prior-day submission unexpectedly accepted')
sql(`INSERT INTO academic_schedule_slots(id,dormitory_id,slot_number,start_time,end_time) VALUES('00000000-0000-4000-8000-000000000822','00000000-0000-4000-8000-000000000303',2,'10:00','11:00');
 INSERT INTO academic_schedule_versions(id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,time_basis) VALUES('00000000-0000-4000-8000-000000000833','00000000-0000-4000-8000-000000000503','00000000-0000-4000-8000-000000000410','00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000822',${day},true,'2020-01-01','LEGACY_UTC')`)
if((await send(partial,{...body,scheduleId:'00000000-0000-4000-8000-000000000833',idempotencyKey:randomUUID()})).status!==404)throw Error('Cross-dormitory access accepted')
const a={...body,idempotencyKey:randomUUID()},b={...body,idempotencyKey:randomUUID()}
const result=await Promise.all([send(full,a),send(partial,b)])
if(result.filter(x=>x.status===201).length!==1||result.filter(x=>x.status===409).length!==1)throw Error('Concurrent first claim failed '+JSON.stringify(result.map(x=>x.status)))
const winner=result[0].status===201?full:partial, payload=result[0].status===201?a:b
const after=await preview(full,200)
if(!after.data.alreadySubmitted||after.data.records.length!==3||after.data.records.some(x=>x.status!=='PRESENT'))throw Error('Submitted session missing in preview')
if((await monitor(full,200)).data[0]?.state!=='SAVED')throw Error('Monitor saved state mismatch')
const record=after.data.records[0].recordId
sql(`INSERT INTO access_user_overrides SELECT u.id,p.id,true FROM identity_users u CROSS JOIN access_permissions p WHERE u.username='allowed' AND p.resource='attendance' AND p.action='correct'`)
async function listCorrections(session,expected,cls='00000000-0000-4000-8000-000000000501') {
 const path='/api/v1/attendance/correction-records',r=await fetch(base+path+'?classId='+cls+'&date='+date,{headers:session?{cookie:session.cookie}:{}})
 let schema=spec.paths[path].get.responses[String(r.status)];if(!schema)throw Error('Undocumented list status '+r.status);if(schema.$ref)schema=spec.components.responses[schema.$ref.split('/').pop()]
 const parsed=await r.json(),valid=ajv.compile({...schema.content['application/json'].schema,components:spec.components});if(!valid(parsed))throw Error(ajv.errorsText(valid.errors));if(r.status!==expected)throw Error(`List expected ${expected}, got ${r.status}`);return parsed
}
await listCorrections(null,401)
await listCorrections(partial,403)
const correctionRecords=await listCorrections(full,200)
if(correctionRecords.data.length!==3||correctionRecords.data[0].revision!==0)throw Error('Correction list mismatch')
async function correct(session, expected) {
 const path='/api/v1/attendance/records/{id}',r=await fetch(base+path.replace('{id}',record),{method:'PATCH',headers:{origin:'http://127.0.0.1:5173','content-type':'application/json',cookie:session.cookie,'x-csrf-token':session.csrf},body:JSON.stringify({expectedRevision:0,status:'SICK',reason:'Synthetic correction'})})
 let schema=spec.paths[path].patch.responses[String(r.status)];if(!schema)throw Error('Undocumented correction status '+r.status);if(schema.$ref)schema=spec.components.responses[schema.$ref.split('/').pop()]
 const body=await r.json(),valid=ajv.compile({...schema.content['application/json'].schema,components:spec.components});if(!valid(body))throw Error(ajv.errorsText(valid.errors));if(r.status!==expected)throw Error(`Correction expected ${expected}, got ${r.status}`)
}
await correct(partial,403)
await correct(full,200)
await correct(full,409)
// The student history includes new attendance and its latest correction.
const historyPath='/api/v1/students/{id}/attendance-history'
const historyResponse=await fetch(base+historyPath.replace('{id}',after.data.records[0].studentId),{headers:{cookie:full.cookie}})
const history=await historyResponse.json()
const historySchema=spec.paths[historyPath].get.responses['200'].content['application/json'].schema
const validHistory=ajv.compile({...historySchema,components:spec.components})
if(historyResponse.status!==200||!validHistory(history)||!history.data.some(row=>row.id===record&&row.status==='SICK'&&row.revision===1))throw Error('New attendance missing from student history: '+historyResponse.status)
const replay=await send(winner,payload)
if(replay.status!==200||replay.body.data.id!==result.find(x=>x.status===201).body.data.id)throw Error('Replay failed')
if((await send(winner,{...payload,records:payload.records.map((r,i)=>i? r : {...r,status:'ABSENT'})})).status!==409)throw Error('Idempotency hash mismatch accepted')
if(winner===partial) {
 sql(`DELETE FROM access_user_dormitories WHERE user_id='00000000-0000-4000-8000-000000000002' AND dormitory_id='00000000-0000-4000-8000-000000000301'`)
 if((await send(partial,payload)).status!==404)throw Error('Replay leaked after scope revocation')
}
sql(`DO $$ BEGIN IF (SELECT count(*) FROM academic_attendance_sessions)<>1 OR (SELECT count(*) FROM academic_attendance_records)<>3 OR (SELECT count(*) FROM academic_attendance_audit_events WHERE action='attendance.submit' AND outcome='success')<>2 THEN RAISE EXCEPTION 'Atomic result mismatch'; END IF; IF EXISTS(SELECT 1 FROM academic_attendance_sessions WHERE actual_teacher_id<>primary_teacher_id) AND ((SELECT count(*) FROM academic_attendance_teacher_statuses WHERE status='PRESENT')<>1 OR (SELECT count(*) FROM academic_attendance_teacher_statuses WHERE status='ABSENT')<>1) THEN RAISE EXCEPTION 'Substitute status mismatch'; END IF; END $$;`)
// A failure to write audit must roll back the whole attendance batch.
sql(`INSERT INTO academic_schedule_slots(id,dormitory_id,slot_number,start_time,end_time) VALUES('00000000-0000-4000-8000-000000000821','00000000-0000-4000-8000-000000000301',2,'09:00','10:00');
 INSERT INTO academic_schedule_versions(id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,time_basis) VALUES('00000000-0000-4000-8000-000000000832','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000410','00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000821',${day},true,'2020-01-01','LEGACY_UTC');
 CREATE FUNCTION synthetic_reject_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='attendance.submit' AND NEW.outcome='success' THEN RAISE EXCEPTION 'synthetic audit failure'; END IF; RETURN NEW; END $$;
 CREATE TRIGGER synthetic_reject_audit BEFORE INSERT ON academic_attendance_audit_events FOR EACH ROW EXECUTE FUNCTION synthetic_reject_audit();`)
const failed=await send(full,{...body,scheduleId:'00000000-0000-4000-8000-000000000832',idempotencyKey:randomUUID()})
if(failed.status!==503)throw Error('Audit failure did not fail safely')
sql(`DO $$ BEGIN IF (SELECT count(*) FROM academic_attendance_sessions)<>1 OR (SELECT count(*) FROM academic_attendance_records)<>3 THEN RAISE EXCEPTION 'Audit failure did not roll back'; END IF; END $$; DROP TRIGGER synthetic_reject_audit ON academic_attendance_audit_events; DROP FUNCTION synthetic_reject_audit();`)
// Boundary: one round-trip for a 500-student roster; all rows commit atomically.
sql(`INSERT INTO academic_students(id,nis,name,group_scope,status,dormitory_id,class_id) SELECT gen_random_uuid(),'batch-'||n,'Synthetic Batch','PUTRA','ACTIVE','00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000501' FROM generate_series(1,497) n;
 INSERT INTO academic_schedule_slots(id,dormitory_id,slot_number,start_time,end_time) VALUES('00000000-0000-4000-8000-000000000824','00000000-0000-4000-8000-000000000301',3,'12:00','13:00');
 INSERT INTO academic_schedule_versions(id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,time_basis) VALUES('00000000-0000-4000-8000-000000000835','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000410','00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000824',${day},true,'2020-01-01','LEGACY_UTC')`)
const ids=execFileSync('docker',['exec',container,'psql','-U','sigap_test','-d','sigap_test','-A','-t','-c',"SELECT id FROM academic_students WHERE class_id='00000000-0000-4000-8000-000000000501' AND status='ACTIVE' ORDER BY id"],{encoding:'utf8'}).trim().split('\n')
if(ids.length!==500)throw Error('Synthetic boundary fixture incorrect')
const large=await send(full,{...body,scheduleId:'00000000-0000-4000-8000-000000000835',idempotencyKey:randomUUID(),records:ids.map(studentId=>({studentId,status:'PRESENT'}))})
if(large.status!==201)throw Error('500-student submission failed: '+large.status)
sql(`DO $$ BEGIN IF (SELECT count(*) FROM academic_attendance_records WHERE session_id='${large.body.data.id}')<>500 THEN RAISE EXCEPTION 'Batch count mismatch'; END IF; END $$`)
console.log('V1 submit API: contract, scope, concurrent first claim, replay and teacher statuses passed.')
