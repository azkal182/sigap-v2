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
const fullSession=await login('allowed'),partialSession=await login('partial'),deniedSession=await login('denied')
const full=fullSession.cookie,partial=partialSession.cookie,denied=deniedSession.cookie
// V0d teacher list: a teacher shared with an out-of-scope dormitory must not
// expose that assignment; a completely inaccessible teacher must not affect counts.
sql(`INSERT INTO access_permissions(id,resource,action) VALUES('00000000-0000-4000-8000-000000000207','teacher','view');
 INSERT INTO access_user_overrides SELECT id,'00000000-0000-4000-8000-000000000207',true FROM identity_users WHERE username IN ('allowed','partial');
 INSERT INTO academic_teachers(id,user_id,name) VALUES('00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000001','Synthetic Teacher A'),('00000000-0000-4000-8000-000000000802','00000000-0000-4000-8000-000000000002','Synthetic Teacher B');
 INSERT INTO academic_teacher_dormitories(teacher_id,dormitory_id) VALUES('00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000301'),('00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000302'),('00000000-0000-4000-8000-000000000802','00000000-0000-4000-8000-000000000302')`)
async function teacherList(path,expected,cookie) {
 const r=await fetch(base+path,{headers:cookie?{cookie}:{}});let d=spec.paths['/api/v1/teachers'].get.responses[String(r.status)]
 if(!d)throw Error(`Undocumented teacher response ${r.status}`);if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Teacher expected ${expected}, got ${r.status}`);return p
}
await teacherList('/api/v1/teachers',401)
await teacherList('/api/v1/teachers',403,denied)
await teacherList('/api/v1/teachers?limit=0',400,partial)
const teacherPartial=await teacherList('/api/v1/teachers',200,partial)
if(teacherPartial.meta.pagination.total!==1||teacherPartial.data[0].dormitories.length!==1||teacherPartial.data[0].dormitories[0].groupScope!=='PUTRA')throw Error('Teacher assignment scope leak')
const teacherFull=await teacherList('/api/v1/teachers?limit=1&page=2',200,full)
if(teacherFull.meta.pagination.total!==2||teacherFull.data.length!==1)throw Error('Teacher pagination mismatch')
if((await teacherList('/api/v1/teachers?dormitoryId=00000000-0000-4000-8000-000000000302',200,partial)).meta.pagination.total!==0)throw Error('Teacher filter bypassed scope')
if((await teacherList('/api/v1/teachers?active=false',200,full)).meta.pagination.total!==0)throw Error('Teacher status filter mismatch')
await teacherList('/api/v1/teachers?active=invalid',400,full)
async function teacherDetail(session,teacher,expected) {
 const r=await fetch(base+`/api/v1/teachers/${teacher}`,{headers:session?{cookie:session.cookie}:{}});let d=spec.paths['/api/v1/teachers/{id}'].get.responses[String(r.status)];if(!d)throw Error('Undocumented teacher detail status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Teacher detail expected ${expected}, got ${r.status}`);return p
}
await teacherDetail(null,'00000000-0000-4000-8000-000000000801',401)
await teacherDetail(deniedSession,'00000000-0000-4000-8000-000000000801',403)
await teacherDetail(partialSession,'00000000-0000-4000-8000-000000000802',404)
if((await teacherDetail(partialSession,'00000000-0000-4000-8000-000000000801',200)).data.dormitories.length!==1)throw Error('Teacher detail scope leak')
sql(`INSERT INTO access_permissions(id,resource,action) VALUES('00000000-0000-4000-8000-000000000208','dormitory.schedule','view'),('00000000-0000-4000-8000-000000000209','teacher.schedule','view');
 INSERT INTO access_user_overrides(user_id,permission_id,allow) VALUES('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000208',true),('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000209',true);
 INSERT INTO academic_classes(id,name,dormitory_id,track_id,active) VALUES('00000000-0000-4000-8000-000000000505','Other class','00000000-0000-4000-8000-000000000302','00000000-0000-4000-8000-000000000401',true);
 INSERT INTO academic_schedule_slots(id,dormitory_id,slot_number,start_time,end_time) VALUES('00000000-0000-4000-8000-000000000820','00000000-0000-4000-8000-000000000301',1,'08:00','09:00'),('00000000-0000-4000-8000-000000000821','00000000-0000-4000-8000-000000000302',1,'08:00','09:00');
 INSERT INTO academic_schedule_versions(id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,valid_to,time_basis) VALUES('00000000-0000-4000-8000-000000000830','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000410','00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000820',0,true,'2020-02-01','2020-01-01','LEGACY_UTC'),('00000000-0000-4000-8000-000000000831','00000000-0000-4000-8000-000000000505','00000000-0000-4000-8000-000000000410','00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000821',1,true,'2020-01-01',null,'LEGACY_UTC');
 INSERT INTO academic_teacher_substitute_pairs(id,primary_teacher_id,substitute_teacher_id,valid_from) VALUES('00000000-0000-4000-8000-000000000840','00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000802',now()-interval '1 day')`)
async function scheduleList(expected,cookie) {
 const r=await fetch(base+'/api/v1/schedules',{headers:cookie?{cookie}:{}});let d=spec.paths['/api/v1/schedules'].get.responses[String(r.status)];if(!d)throw Error('Undocumented schedule status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Schedule expected ${expected}, got ${r.status}`);return p
}
await scheduleList(401)
await scheduleList(403,denied)
const substituteSchedules=await scheduleList(200,partial)
if(substituteSchedules.data.length!==1||substituteSchedules.data[0].groupScope!=='PUTRA'||substituteSchedules.data[0].dayOfWeek!==0||!substituteSchedules.data[0].invalidInterval||substituteSchedules.data[0].timeBasis!=='LEGACY_UTC'||substituteSchedules.data[0].validFrom!=='2020-02-01T00:00:00.000000Z'||substituteSchedules.data[0].validTo!=='2020-01-01T00:00:00.000000Z')throw Error('Substitute schedule scope or legacy time mismatch')
const adminSchedules=await scheduleList(200,full)
if(adminSchedules.meta.pagination.total!==2)throw Error('Administrator schedule scope mismatch')
const filteredScheduleResponse=await fetch(base+'/api/v1/schedules?active=true&dormitoryId=00000000-0000-4000-8000-000000000302',{headers:{cookie:full}}),filteredScheduleBody=await filteredScheduleResponse.json()
const scheduleSchema=ajv.compile({...spec.paths['/api/v1/schedules'].get.responses['200'].content['application/json'].schema,components:spec.components})
if(filteredScheduleResponse.status!==200||!scheduleSchema(filteredScheduleBody)||filteredScheduleBody.data.length!==1||filteredScheduleBody.data[0].groupScope!=='PUTRI')throw Error('Schedule server filter mismatch')
const hiddenScheduleResponse=await fetch(base+'/api/v1/schedules?dormitoryId=00000000-0000-4000-8000-000000000302',{headers:{cookie:partial}}),hiddenScheduleBody=await hiddenScheduleResponse.json()
if(hiddenScheduleResponse.status!==200||hiddenScheduleBody.meta.pagination.total!==0)throw Error('Schedule filter bypassed scope')
if((await fetch(base+'/api/v1/schedules?active=invalid',{headers:{cookie:full}})).status!==400)throw Error('Invalid schedule filter accepted')
sql(`INSERT INTO access_permissions(id,resource,action) VALUES('00000000-0000-4000-8000-000000000210','dormitory.schedule','create'),('00000000-0000-4000-8000-000000000211','dormitory.schedule','update');
 INSERT INTO access_user_overrides SELECT u.id,p.id,true FROM identity_users u CROSS JOIN access_permissions p WHERE u.username IN ('allowed','partial') AND p.id IN ('00000000-0000-4000-8000-000000000210','00000000-0000-4000-8000-000000000211');
 UPDATE academic_schedule_versions SET day_of_week=0 WHERE id='00000000-0000-4000-8000-000000000831'`)
async function scheduleReconciliation(session,expected){
 const r=await fetch(base+'/api/v1/schedules/reconciliation',{headers:session?{cookie:session.cookie}:{}});let d=spec.paths['/api/v1/schedules/reconciliation'].get.responses[String(r.status)];if(!d)throw Error('Undocumented schedule reconciliation status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Schedule reconciliation expected ${expected}, got ${r.status}`);if(r.headers.get('x-request-id')!==p.meta.requestId)throw Error('Schedule reconciliation request ID mismatch');return p
}
await scheduleReconciliation(null,401)
await scheduleReconciliation(partialSession,403)
const scheduleIssues=await scheduleReconciliation(fullSession,200)
if(scheduleIssues.data.length!==2||!scheduleIssues.data.some(x=>x.invalidInterval&&x.overlappingScheduleIds.length===1))throw Error('Schedule reconciliation mismatch')
async function createSchedule(session,body,expected,csrf=true) {
 const headers={cookie:session.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json'};if(csrf)headers['x-csrf-token']=session.csrf
 const r=await fetch(base+'/api/v1/schedules',{method:'POST',headers,body:JSON.stringify(body)});let d=spec.paths['/api/v1/schedules'].post.responses[String(r.status)];if(!d)throw Error(`Undocumented create schedule ${r.status}`);if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Create schedule expected ${expected}, got ${r.status}`);return p
}
const scheduleInput={classId:'00000000-0000-4000-8000-000000000501',subjectId:'00000000-0000-4000-8000-000000000410',teacherId:'00000000-0000-4000-8000-000000000801',slotId:'00000000-0000-4000-8000-000000000820',dayOfWeek:0}
await createSchedule(fullSession,scheduleInput,403,false)
await createSchedule(partialSession,scheduleInput,403)
async function slots(method,session,body,expected) {
 const headers=session?{cookie:session.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json','x-csrf-token':session.csrf}:{}
 const r=await fetch(base+'/api/v1/schedule-slots',{method,headers,...(body?{body:JSON.stringify(body)}:{})});let d=spec.paths['/api/v1/schedule-slots'][method.toLowerCase()].responses[String(r.status)];if(!d)throw Error('Undocumented slot status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Slot expected ${expected}, got ${r.status}`);return p
}
await slots('GET',null,null,401)
await slots('GET',deniedSession,null,403)
await slots('GET',partialSession,null,403)
if((await slots('GET',fullSession,null,200)).meta.pagination.total!==2)throw Error('Slot scope list mismatch')
const slotInput={dormitoryId:'00000000-0000-4000-8000-000000000301',slotNumber:2,startTime:'10:00',endTime:'11:00'}
await slots('POST',fullSession,{...slotInput,startTime:'25:00'},400)
await slots('POST',partialSession,{...slotInput,dormitoryId:'00000000-0000-4000-8000-000000000302'},404)
sql("CREATE FUNCTION fail_slot_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='slot.create' THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_slot BEFORE INSERT ON academic_teacher_audit_events FOR EACH ROW EXECUTE FUNCTION fail_slot_audit()")
await slots('POST',fullSession,slotInput,503)
sql("DROP TRIGGER fail_slot ON academic_teacher_audit_events; DROP FUNCTION fail_slot_audit(); DO $$ BEGIN IF EXISTS(SELECT 1 FROM academic_schedule_slots WHERE dormitory_id='00000000-0000-4000-8000-000000000301' AND slot_number=2) THEN RAISE EXCEPTION 'Slot audit rollback failed'; END IF; END $$")
const createdSlot=await slots('POST',fullSession,slotInput,201)
await slots('POST',fullSession,slotInput,409)
sql("INSERT INTO academic_schedule_versions(id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,time_basis) VALUES('00000000-0000-4000-8000-000000000834','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000410','00000000-0000-4000-8000-000000000801','"+createdSlot.data.id+"',4,true,'2020-01-01','LEGACY_UTC'); UPDATE access_user_overrides SET allow=false WHERE user_id='00000000-0000-4000-8000-000000000002' AND permission_id='00000000-0000-4000-8000-000000000210'")
await createSchedule(partialSession,{...scheduleInput,slotId:createdSlot.data.id,dayOfWeek:5},403)
const editOnly=await createSchedule(partialSession,{...scheduleInput,slotId:createdSlot.data.id,dayOfWeek:5,replacesScheduleId:'00000000-0000-4000-8000-000000000834'},201)
await closeSchedule(partialSession,editOnly.data.id,200)
sql("UPDATE access_user_overrides SET allow=true WHERE user_id='00000000-0000-4000-8000-000000000002' AND permission_id='00000000-0000-4000-8000-000000000210'")
const conflictPreview=await createSchedule(fullSession,scheduleInput,200)
if(conflictPreview.data.conflicts.length!==2)throw Error('Schedule conflicts mismatch')
sql("DO $$ BEGIN IF (SELECT count(*) FROM academic_schedule_versions WHERE id IN ('00000000-0000-4000-8000-000000000830','00000000-0000-4000-8000-000000000831') AND active)<>2 THEN RAISE EXCEPTION 'Preview mutated schedules'; END IF; END $$")
await createSchedule(fullSession,{...scheduleInput,confirmedConflictIds:['00000000-0000-4000-8000-000000000830']},409)
const confirmed={...scheduleInput,confirmedConflictIds:conflictPreview.data.conflicts.map(c=>c.id)}
sql("CREATE FUNCTION fail_schedule_write_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='schedule.close' THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_schedule_write BEFORE INSERT ON academic_teacher_audit_events FOR EACH ROW EXECUTE FUNCTION fail_schedule_write_audit()")
await createSchedule(fullSession,confirmed,503)
sql("DROP TRIGGER fail_schedule_write ON academic_teacher_audit_events; DROP FUNCTION fail_schedule_write_audit(); DO $$ BEGIN IF (SELECT count(*) FROM academic_schedule_versions WHERE id IN ('00000000-0000-4000-8000-000000000830','00000000-0000-4000-8000-000000000831') AND active)<>2 THEN RAISE EXCEPTION 'Audit failure did not roll back'; END IF; END $$")
const createdSchedule=await createSchedule(fullSession,confirmed,201)
sql("DO $$ BEGIN IF (SELECT count(*) FROM academic_schedule_versions WHERE id IN ('00000000-0000-4000-8000-000000000830','00000000-0000-4000-8000-000000000831') AND NOT active AND ended_at IS NOT NULL)<>2 OR NOT EXISTS(SELECT 1 FROM academic_schedule_versions WHERE id='00000000-0000-4000-8000-000000000830' AND valid_from='2020-02-01' AND valid_to='2020-01-01' AND time_basis='LEGACY_UTC') THEN RAISE EXCEPTION 'Schedule history mismatch'; END IF; END $$")
const raceInput={...scheduleInput,confirmedConflictIds:[createdSchedule.data.id]}
const scheduleRaceHeaders={cookie:fullSession.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json','x-csrf-token':fullSession.csrf}
const scheduleRace=await Promise.all([1,2].map(()=>fetch(base+'/api/v1/schedules',{method:'POST',headers:scheduleRaceHeaders,body:JSON.stringify(raceInput)})))
if(scheduleRace.map(r=>r.status).sort().join(',')!=='201,409')throw Error('Parallel schedule replacement test failed')
sql(`INSERT INTO academic_schedule_slots(id,dormitory_id,slot_number,start_time,end_time) VALUES('00000000-0000-4000-8000-000000000822','00000000-0000-4000-8000-000000000303',1,'09:30','10:30');
 INSERT INTO academic_schedule_versions(id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,time_basis) VALUES('00000000-0000-4000-8000-000000000832','00000000-0000-4000-8000-000000000503','00000000-0000-4000-8000-000000000410','00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000822',0,true,'2020-01-01','LEGACY_UTC')`)
async function updateSlot(session,slot,body,expected) {
 const r=await fetch(base+`/api/v1/schedule-slots/${slot}`,{method:'PUT',headers:{cookie:session.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json','x-csrf-token':session.csrf},body:JSON.stringify(body)})
 let d=spec.paths['/api/v1/schedule-slots/{id}'].put.responses[String(r.status)];if(!d)throw Error('Undocumented slot update status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Update slot expected ${expected}, got ${r.status}`);return p
}
const oldSlot='00000000-0000-4000-8000-000000000820',slotChange={startTime:'09:00',endTime:'10:00'}
await updateSlot(partialSession,oldSlot,slotChange,403)
const slotConflicts=await updateSlot(fullSession,oldSlot,slotChange,200)
if(slotConflicts.data.conflicts.length!==1||slotConflicts.data.conflicts[0].id!=='00000000-0000-4000-8000-000000000832')throw Error('Slot conflict preview mismatch')
await updateSlot(fullSession,oldSlot,{...slotChange,confirmedConflictIds:[]},409)
const confirmedSlotChange={...slotChange,confirmedConflictIds:slotConflicts.data.conflicts.map(c=>c.id)}
sql("CREATE FUNCTION fail_slot_update_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='schedule.reslot' THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_slot_update BEFORE INSERT ON academic_teacher_audit_events FOR EACH ROW EXECUTE FUNCTION fail_slot_update_audit()")
await updateSlot(fullSession,oldSlot,confirmedSlotChange,503)
sql("DROP TRIGGER fail_slot_update ON academic_teacher_audit_events; DROP FUNCTION fail_slot_update_audit(); DO $$ BEGIN IF EXISTS(SELECT 1 FROM academic_schedule_slots WHERE id='00000000-0000-4000-8000-000000000820' AND retired_at IS NOT NULL) OR NOT EXISTS(SELECT 1 FROM academic_schedule_versions WHERE id='00000000-0000-4000-8000-000000000832' AND active) THEN RAISE EXCEPTION 'Slot update rollback failed'; END IF; END $$")
const changedSlot=await updateSlot(fullSession,oldSlot,confirmedSlotChange,200)
if(!changedSlot.data.id||changedSlot.data.id===oldSlot)throw Error('Slot version was not created')
sql("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_schedule_slots WHERE id='00000000-0000-4000-8000-000000000820' AND retired_at IS NOT NULL AND start_time='08:00') OR NOT EXISTS(SELECT 1 FROM academic_schedule_versions n JOIN academic_schedule_versions old ON old.id=n.source_schedule_id JOIN academic_schedule_slots old_slot ON old_slot.id=old.slot_id JOIN academic_schedule_slots new_slot ON new_slot.id=n.slot_id WHERE n.active AND NOT old.active AND old_slot.id='00000000-0000-4000-8000-000000000820' AND old_slot.start_time='08:00' AND new_slot.start_time='09:00' AND n.valid_from=old.valid_from AND n.time_basis=old.time_basis) OR EXISTS(SELECT 1 FROM academic_schedule_versions WHERE id='00000000-0000-4000-8000-000000000832' AND active) THEN RAISE EXCEPTION 'Slot schedule history mismatch'; END IF; END $$")
async function closeSchedule(session,scheduleId,expected){
 const r=await fetch(base+`/api/v1/schedules/${scheduleId}`,{method:'DELETE',headers:{cookie:session.cookie,origin:'http://127.0.0.1:5173','x-csrf-token':session.csrf}})
 let d=spec.paths['/api/v1/schedules/{id}'].delete.responses[String(r.status)];if(!d)throw Error('Undocumented close status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Close schedule expected ${expected}, got ${r.status}`);return p
}
let liveSchedule=(await scheduleList(200,full)).data.find(s=>s.slotId===changedSlot.data.id&&s.active)
if(!liveSchedule)throw Error('Updated active schedule not visible')
const editScheduleInput={...scheduleInput,slotId:changedSlot.data.id,dayOfWeek:3,replacesScheduleId:liveSchedule.id}
sql("CREATE FUNCTION fail_schedule_edit_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='schedule.close' THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_schedule_edit BEFORE INSERT ON academic_teacher_audit_events FOR EACH ROW EXECUTE FUNCTION fail_schedule_edit_audit()")
await createSchedule(fullSession,editScheduleInput,503)
sql("DROP TRIGGER fail_schedule_edit ON academic_teacher_audit_events; DROP FUNCTION fail_schedule_edit_audit(); DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_schedule_versions WHERE id='"+liveSchedule.id+"' AND active) THEN RAISE EXCEPTION 'Schedule edit rollback failed'; END IF; END $$")
const editedSchedule=await createSchedule(fullSession,editScheduleInput,201)
await createSchedule(fullSession,editScheduleInput,409)
sql("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_schedule_versions n JOIN academic_schedule_versions old ON n.source_schedule_id=old.id WHERE n.id='"+editedSchedule.data.id+"' AND old.id='"+liveSchedule.id+"' AND n.active AND NOT old.active) THEN RAISE EXCEPTION 'Schedule version linkage missing'; END IF; END $$")
liveSchedule=(await scheduleList(200,full)).data.find(s=>s.id===editedSchedule.data.id)
if(!liveSchedule)throw Error('Edited schedule not visible')
async function closeSlot(session,slotId,expected){
 const r=await fetch(base+`/api/v1/schedule-slots/${slotId}`,{method:'DELETE',headers:{cookie:session.cookie,origin:'http://127.0.0.1:5173','x-csrf-token':session.csrf}})
 let d=spec.paths['/api/v1/schedule-slots/{id}'].delete.responses[String(r.status)];if(!d)throw Error('Undocumented close slot status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Close slot expected ${expected}, got ${r.status}`);return p
}
await closeSlot(deniedSession,changedSlot.data.id,403)
await closeSlot(partialSession,'00000000-0000-4000-8000-000000000821',404)
await closeSlot(fullSession,changedSlot.data.id,409)
await closeSchedule(deniedSession,liveSchedule.id,403)
await closeSchedule(partialSession,'00000000-0000-4000-8000-000000000832',404)
sql("CREATE FUNCTION fail_close_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='schedule.close' THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_close BEFORE INSERT ON academic_teacher_audit_events FOR EACH ROW EXECUTE FUNCTION fail_close_audit()")
await closeSchedule(fullSession,liveSchedule.id,503)
sql("DROP TRIGGER fail_close ON academic_teacher_audit_events; DROP FUNCTION fail_close_audit(); DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_schedule_versions WHERE id='"+liveSchedule.id+"' AND active) THEN RAISE EXCEPTION 'Schedule close rollback failed'; END IF; END $$")
await closeSchedule(fullSession,liveSchedule.id,200)
await closeSchedule(fullSession,liveSchedule.id,200)
if((await scheduleList(200,full)).data.find(s=>s.id===liveSchedule.id).active)throw Error('Schedule remained active')
sql("CREATE FUNCTION fail_slot_close_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='slot.close' THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_slot_close BEFORE INSERT ON academic_teacher_audit_events FOR EACH ROW EXECUTE FUNCTION fail_slot_close_audit()")
await closeSlot(fullSession,changedSlot.data.id,503)
sql("DROP TRIGGER fail_slot_close ON academic_teacher_audit_events; DROP FUNCTION fail_slot_close_audit(); DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_schedule_slots WHERE id='"+changedSlot.data.id+"' AND retired_at IS NULL) THEN RAISE EXCEPTION 'Slot close rollback failed'; END IF; END $$")
await closeSlot(fullSession,changedSlot.data.id,200)
await closeSlot(fullSession,changedSlot.data.id,200)
sql("UPDATE academic_teacher_substitute_pairs SET valid_to=now() WHERE id='00000000-0000-4000-8000-000000000840'")
if((await scheduleList(200,partial)).data.length!==0)throw Error('Expired substitute schedule visible')
sql(`INSERT INTO access_permissions(id,resource,action) VALUES('00000000-0000-4000-8000-000000000212','dormitory.teacher','edit');
 INSERT INTO access_user_overrides SELECT id,'00000000-0000-4000-8000-000000000212',true FROM identity_users WHERE username IN ('allowed','partial');
 INSERT INTO academic_teachers(id,user_id,name) VALUES('00000000-0000-4000-8000-000000000803','00000000-0000-4000-8000-000000000003','Synthetic Teacher C');
 INSERT INTO academic_teacher_dormitories(teacher_id,dormitory_id) VALUES('00000000-0000-4000-8000-000000000803','00000000-0000-4000-8000-000000000301')`)
async function assignSubstitute(session,primary,substitute,expected) {
 const r=await fetch(base+`/api/v1/teachers/${primary}/substitute`,{method:'PUT',headers:{cookie:session.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json','x-csrf-token':session.csrf},body:JSON.stringify({substituteTeacherId:substitute})})
 let d=spec.paths['/api/v1/teachers/{id}/substitute'].put.responses[String(r.status)];if(!d)throw Error('Undocumented substitute status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Substitute expected ${expected}, got ${r.status}`);return p
}
const primaryTeacher='00000000-0000-4000-8000-000000000801',substituteTeacher='00000000-0000-4000-8000-000000000802',thirdTeacher='00000000-0000-4000-8000-000000000803'
await assignSubstitute(fullSession,primaryTeacher,primaryTeacher,400)
await assignSubstitute(partialSession,primaryTeacher,substituteTeacher,404)
const assigned=await assignSubstitute(fullSession,primaryTeacher,substituteTeacher,200)
async function getSubstitute(session,teacher,expected) {
 const r=await fetch(base+`/api/v1/teachers/${teacher}/substitute`,{headers:session?{cookie:session.cookie}:{}})
 let d=spec.paths['/api/v1/teachers/{id}/substitute'].get.responses[String(r.status)];if(!d)throw Error('Undocumented substitute read status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Read substitute expected ${expected}, got ${r.status}`);return p
}
await getSubstitute(null,primaryTeacher,401)
await getSubstitute(deniedSession,primaryTeacher,403)
await getSubstitute(partialSession,primaryTeacher,404)
if((await getSubstitute(fullSession,primaryTeacher,200)).data.substituteTeacherId!==substituteTeacher)throw Error('Substitute read mismatch')
if((await getSubstitute(fullSession,thirdTeacher,200)).data!==null)throw Error('Unassigned substitute must be null')
if((await assignSubstitute(fullSession,primaryTeacher,substituteTeacher,200)).data.id!==assigned.data.id)throw Error('Substitute assignment not idempotent')
await assignSubstitute(fullSession,thirdTeacher,substituteTeacher,409)
sql("CREATE FUNCTION fail_pair_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='teacher.substitute' THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_pair BEFORE INSERT ON academic_teacher_audit_events FOR EACH ROW EXECUTE FUNCTION fail_pair_audit()")
await assignSubstitute(fullSession,primaryTeacher,thirdTeacher,503)
sql("DROP TRIGGER fail_pair ON academic_teacher_audit_events; DROP FUNCTION fail_pair_audit(); DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_teacher_substitute_pairs WHERE id='"+assigned.data.id+"' AND valid_to IS NULL) THEN RAISE EXCEPTION 'Pair audit rollback failed'; END IF; END $$")
await assignSubstitute(fullSession,primaryTeacher,thirdTeacher,200)
sql("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_teacher_substitute_pairs WHERE id='"+assigned.data.id+"' AND valid_to IS NOT NULL) THEN RAISE EXCEPTION 'Pair history missing'; END IF; END $$")
sql(`INSERT INTO identity_users(id,username,display_name,password_hash,enabled) VALUES('00000000-0000-4000-8000-000000000004','new-teacher','Synthetic new teacher','$2b$04$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',true);
 INSERT INTO access_permissions(id,resource,action) VALUES('00000000-0000-4000-8000-000000000213','dormitory.teacher','create');
 INSERT INTO access_user_overrides SELECT id,'00000000-0000-4000-8000-000000000213',true FROM identity_users WHERE username IN ('allowed','partial')`)
async function createTeacher(session,body,expected) {
 const r=await fetch(base+'/api/v1/teachers',{method:'POST',headers:{cookie:session.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json','x-csrf-token':session.csrf},body:JSON.stringify(body)})
 let d=spec.paths['/api/v1/teachers'].post.responses[String(r.status)];if(!d)throw Error('Undocumented teacher create status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Create teacher expected ${expected}, got ${r.status}`);return p
}
const teacherInput={userId:'00000000-0000-4000-8000-000000000004',name:'Synthetic New',dormitoryIds:['00000000-0000-4000-8000-000000000301']}
await createTeacher(deniedSession,teacherInput,403)
await createTeacher(fullSession,{...teacherInput,dormitoryIds:[]},400)
await createTeacher(partialSession,{...teacherInput,dormitoryIds:['00000000-0000-4000-8000-000000000302']},404)
sql("CREATE FUNCTION fail_teacher_create_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='teacher.create' THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_teacher_create BEFORE INSERT ON academic_teacher_audit_events FOR EACH ROW EXECUTE FUNCTION fail_teacher_create_audit()")
await createTeacher(fullSession,teacherInput,503)
sql("DROP TRIGGER fail_teacher_create ON academic_teacher_audit_events; DROP FUNCTION fail_teacher_create_audit(); DO $$ BEGIN IF EXISTS(SELECT 1 FROM academic_teachers WHERE user_id='00000000-0000-4000-8000-000000000004') THEN RAISE EXCEPTION 'Teacher audit rollback failed'; END IF; END $$")
await createTeacher(fullSession,teacherInput,201)
await createTeacher(fullSession,teacherInput,409)
async function homeroom(method,session,classId,body,expected) {
 const r=await fetch(base+`/api/v1/classes/${classId}/homeroom`,{method,headers:session?{cookie:session.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json','x-csrf-token':session.csrf}:{},...(body?{body:JSON.stringify(body)}:{})})
 let d=spec.paths['/api/v1/classes/{id}/homeroom'][method.toLowerCase()].responses[String(r.status)];if(!d)throw Error('Undocumented homeroom status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Homeroom expected ${expected}, got ${r.status}`);return p
}
const classA='00000000-0000-4000-8000-000000000501',classA2='00000000-0000-4000-8000-000000000502',classB='00000000-0000-4000-8000-000000000505'
await homeroom('GET',null,classA,null,401)
await homeroom('GET',deniedSession,classA,null,403)
await homeroom('GET',partialSession,classB,null,404)
const initialHomeroom=await homeroom('GET',partialSession,classA,null,200)
if(initialHomeroom.data.assignment!==null||initialHomeroom.data.legacyTeacherName!=='Synthetic Teacher')throw Error('Legacy homeroom text missing')
const assignedHomeroom=await homeroom('PUT',fullSession,classA,{teacherId:primaryTeacher},200)
if((await homeroom('PUT',fullSession,classA,{teacherId:primaryTeacher},200)).data.id!==assignedHomeroom.data.id)throw Error('Homeroom idempotency failed')
await homeroom('PUT',fullSession,classA2,{teacherId:primaryTeacher},409)
sql("CREATE FUNCTION fail_homeroom_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='homeroom.assign' THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_homeroom BEFORE INSERT ON academic_teacher_audit_events FOR EACH ROW EXECUTE FUNCTION fail_homeroom_audit()")
await homeroom('PUT',fullSession,classA,{teacherId:thirdTeacher},503)
sql("DROP TRIGGER fail_homeroom ON academic_teacher_audit_events; DROP FUNCTION fail_homeroom_audit(); DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_class_homeroom_assignments WHERE id='"+assignedHomeroom.data.id+"' AND valid_to IS NULL) THEN RAISE EXCEPTION 'Homeroom rollback failed'; END IF; END $$")
await homeroom('PUT',fullSession,classA,{teacherId:thirdTeacher},200)
const changedHomeroom=await homeroom('GET',fullSession,classA,null,200)
if(changedHomeroom.data.assignment.teacherId!==thirdTeacher||changedHomeroom.data.legacyTeacherName!=='Synthetic Teacher')throw Error('Homeroom update mismatch')
sql("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_class_homeroom_assignments WHERE id='"+assignedHomeroom.data.id+"' AND valid_to IS NOT NULL) THEN RAISE EXCEPTION 'Homeroom history missing'; END IF; END $$")
async function updateTeacher(session,teacher,body,expected) {
 const r=await fetch(base+`/api/v1/teachers/${teacher}`,{method:'PATCH',headers:{cookie:session.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json','x-csrf-token':session.csrf},body:JSON.stringify(body)})
 let d=spec.paths['/api/v1/teachers/{id}'].patch.responses[String(r.status)];if(!d)throw Error('Undocumented teacher update status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Update teacher expected ${expected}, got ${r.status}`);return p
}
await updateTeacher(deniedSession,primaryTeacher,{name:'Renamed'},403)
await updateTeacher(partialSession,primaryTeacher,{name:'Renamed'},404)
await updateTeacher(fullSession,primaryTeacher,{name:' '},400)
sql("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_teacher_audit_events WHERE actor_id='00000000-0000-4000-8000-000000000001' AND action='teacher.update' AND outcome='denied') THEN RAISE EXCEPTION 'Invalid request was not audited'; END IF; END $$")
sql("CREATE FUNCTION fail_teacher_update_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='teacher.update' THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_teacher_update BEFORE INSERT ON academic_teacher_audit_events FOR EACH ROW EXECUTE FUNCTION fail_teacher_update_audit()")
await updateTeacher(fullSession,primaryTeacher,{name:' '},503)
await updateTeacher(fullSession,primaryTeacher,{name:'Renamed'},503)
sql("DROP TRIGGER fail_teacher_update ON academic_teacher_audit_events; DROP FUNCTION fail_teacher_update_audit(); DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_teachers WHERE id='00000000-0000-4000-8000-000000000801' AND name='Synthetic Teacher A') OR EXISTS(SELECT 1 FROM academic_teacher_name_changes WHERE teacher_id='00000000-0000-4000-8000-000000000801') THEN RAISE EXCEPTION 'Teacher update rollback failed'; END IF; END $$")
await updateTeacher(fullSession,primaryTeacher,{name:'Renamed'},200)
await updateTeacher(fullSession,primaryTeacher,{name:'Renamed'},200)
sql("DO $$ BEGIN IF (SELECT count(*) FROM academic_teacher_name_changes WHERE teacher_id='00000000-0000-4000-8000-000000000801')<>1 OR NOT EXISTS(SELECT 1 FROM identity_users WHERE id='00000000-0000-4000-8000-000000000001' AND display_name='Synthetic') THEN RAISE EXCEPTION 'Teacher name history mismatch'; END IF; END $$")
async function setTeacherStatus(session,teacher,active,expected){
 const r=await fetch(base+`/api/v1/teachers/${teacher}/status`,{method:'PUT',headers:{cookie:session.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json','x-csrf-token':session.csrf},body:JSON.stringify({active})})
 let d=spec.paths['/api/v1/teachers/{id}/status'].put.responses[String(r.status)];if(!d)throw Error('Undocumented teacher status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Teacher status expected ${expected}, got ${r.status}`);return p
}
await setTeacherStatus(deniedSession,primaryTeacher,false,403)
await setTeacherStatus(partialSession,primaryTeacher,false,404)
await setTeacherStatus(fullSession,thirdTeacher,false,409)
sql("INSERT INTO academic_schedule_versions(id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,time_basis) VALUES('00000000-0000-4000-8000-000000000833','00000000-0000-4000-8000-000000000503','00000000-0000-4000-8000-000000000410','00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000822',2,true,'2020-01-01','LEGACY_UTC')")
await setTeacherStatus(fullSession,primaryTeacher,false,409)
await closeSchedule(fullSession,'00000000-0000-4000-8000-000000000833',200)
sql("CREATE FUNCTION fail_teacher_status_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='teacher.deactivate' THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_teacher_status BEFORE INSERT ON academic_teacher_audit_events FOR EACH ROW EXECUTE FUNCTION fail_teacher_status_audit()")
await setTeacherStatus(fullSession,primaryTeacher,false,503)
sql("DROP TRIGGER fail_teacher_status ON academic_teacher_audit_events; DROP FUNCTION fail_teacher_status_audit(); DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_teachers WHERE id='00000000-0000-4000-8000-000000000801' AND active) THEN RAISE EXCEPTION 'Teacher status rollback failed'; END IF; END $$")
await setTeacherStatus(fullSession,primaryTeacher,false,200)
sql("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM identity_users WHERE id='00000000-0000-4000-8000-000000000001' AND enabled) THEN RAISE EXCEPTION 'Account unexpectedly disabled'; END IF; END $$")
await setTeacherStatus(fullSession,primaryTeacher,true,200)
async function setTeacherDormitories(session,teacher,dormitoryIds,expected){
 const r=await fetch(base+`/api/v1/teachers/${teacher}/dormitories`,{method:'PUT',headers:{cookie:session.cookie,origin:'http://127.0.0.1:5173','content-type':'application/json','x-csrf-token':session.csrf},body:JSON.stringify({dormitoryIds})})
 let d=spec.paths['/api/v1/teachers/{id}/dormitories'].put.responses[String(r.status)];if(!d)throw Error('Undocumented teacher dormitory status');if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(),v=ajv.compile({...d.content['application/json'].schema,components:spec.components});if(!v(p))throw Error(ajv.errorsText(v.errors));if(r.status!==expected)throw Error(`Teacher dormitories expected ${expected}, got ${r.status}`);return p
}
const dormA='00000000-0000-4000-8000-000000000301',dormB='00000000-0000-4000-8000-000000000302',dormC='00000000-0000-4000-8000-000000000303'
await setTeacherDormitories(deniedSession,primaryTeacher,[dormA],403)
await setTeacherDormitories(partialSession,primaryTeacher,[dormA],404)
await setTeacherDormitories(fullSession,thirdTeacher,[],409)
await setTeacherDormitories(fullSession,primaryTeacher,[dormA,dormA],400)
sql("CREATE FUNCTION fail_teacher_dorm_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='teacher.dormitories' THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_teacher_dorm BEFORE INSERT ON academic_teacher_audit_events FOR EACH ROW EXECUTE FUNCTION fail_teacher_dorm_audit()")
await setTeacherDormitories(fullSession,primaryTeacher,[dormA,dormB,dormC],503)
sql("DROP TRIGGER fail_teacher_dorm ON academic_teacher_audit_events; DROP FUNCTION fail_teacher_dorm_audit(); DO $$ BEGIN IF EXISTS(SELECT 1 FROM academic_teacher_dormitories WHERE teacher_id='00000000-0000-4000-8000-000000000801' AND dormitory_id='00000000-0000-4000-8000-000000000303') THEN RAISE EXCEPTION 'Teacher dormitory rollback failed'; END IF; END $$")
await setTeacherDormitories(fullSession,primaryTeacher,[dormA,dormB,dormC],200)
await setTeacherDormitories(fullSession,primaryTeacher,[dormA,dormC],200)
await setTeacherDormitories(fullSession,primaryTeacher,[],200)
if((await teacherDetail(fullSession,primaryTeacher,200)).data.dormitories.length!==0)throw Error('Unassigned teacher unavailable to full scope')
await teacherDetail(partialSession,primaryTeacher,404)
await setTeacherDormitories(fullSession,primaryTeacher,[dormA,dormB],200)
sql("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_teacher_dormitory_changes WHERE teacher_id='00000000-0000-4000-8000-000000000801' AND action='removed') OR NOT EXISTS(SELECT 1 FROM academic_teacher_dormitory_changes WHERE teacher_id='00000000-0000-4000-8000-000000000801' AND action='added') THEN RAISE EXCEPTION 'Teacher dormitory history missing'; END IF; END $$")
await homeroom('DELETE',deniedSession,classA,null,403)
await homeroom('DELETE',partialSession,classB,null,404)
sql("CREATE FUNCTION fail_homeroom_close_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='homeroom.close' THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_homeroom_close BEFORE INSERT ON academic_teacher_audit_events FOR EACH ROW EXECUTE FUNCTION fail_homeroom_close_audit()")
await homeroom('DELETE',fullSession,classA,null,503)
sql("DROP TRIGGER fail_homeroom_close ON academic_teacher_audit_events; DROP FUNCTION fail_homeroom_close_audit(); DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM academic_class_homeroom_assignments WHERE class_id='00000000-0000-4000-8000-000000000501' AND valid_to IS NULL) THEN RAISE EXCEPTION 'Homeroom close rollback failed'; END IF; END $$")
await homeroom('DELETE',fullSession,classA,null,200)
await homeroom('DELETE',fullSession,classA,null,200)
const closedHomeroom=await homeroom('GET',fullSession,classA,null,200)
if(closedHomeroom.data.assignment!==null||closedHomeroom.data.legacyTeacherName!=='Synthetic Teacher')throw Error('Homeroom close history mismatch')
await setTeacherStatus(fullSession,thirdTeacher,false,200)
await setTeacherStatus(fullSession,thirdTeacher,true,200)
sql("CREATE FUNCTION fail_teacher_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$; CREATE TRIGGER fail_teacher BEFORE INSERT ON academic_teacher_audit_events FOR EACH ROW EXECUTE FUNCTION fail_teacher_audit()")
await teacherList('/api/v1/teachers',503,partial)
sql('DROP TRIGGER fail_teacher ON academic_teacher_audit_events; DROP FUNCTION fail_teacher_audit()')
const validateAudit=ajv.compile({...spec.paths['/api/v1/audit-events'].get.responses['200'].content['application/json'].schema,components:spec.components})
const scheduleAuditResponse=await fetch(base+'/api/v1/audit-events?action=schedule.close',{headers:{cookie:full}}),scheduleAuditBody=await scheduleAuditResponse.json()
if(scheduleAuditResponse.status!==200||!validateAudit(scheduleAuditBody)||!scheduleAuditBody.data.some(e=>e.action==='schedule.close'&&e.outcome==='success'))throw Error('Schedule audit not visible')
console.log('V0d teacher, schedule, slot, homeroom, audit and OpenAPI runtime checks passed.')
