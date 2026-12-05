import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {replayVerifiedEvent,compareEffects} from '../shadow/attendance-pilot.mjs'
const base=process.argv[2],container=process.argv[3]
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Loopback only')
const sql=q=>execFileSync('docker',['exec','-i',container,'psql','-U','sigap_test','-d','sigap_test','-v','ON_ERROR_STOP=1','-q'],{input:q,stdio:['pipe','ignore','pipe']})
const login=await fetch(base+'/api/v1/auth/login',{method:'POST',headers:{origin:'http://127.0.0.1:5173','content-type':'application/json'},body:JSON.stringify({username:'allowed',password:'synthetic-only-password'})})
if(login.status!==200)throw Error('Synthetic login failed')
const cookie=login.headers.get('set-cookie').split(';')[0],csrf=(await login.json()).data.csrfToken
const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),day=new Date(date+'T00:00:00Z').getUTCDay()
sql(`INSERT INTO access_user_overrides SELECT u.id,p.id,true FROM identity_users u CROSS JOIN access_permissions p WHERE u.username='allowed' AND p.resource='attendance' AND p.action IN ('create','view');
 INSERT INTO academic_teachers(id,user_id,name) VALUES('00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000001','Synthetic');
 INSERT INTO academic_schedule_slots(id,dormitory_id,slot_number,start_time,end_time) VALUES('00000000-0000-4000-8000-000000000820','00000000-0000-4000-8000-000000000301',1,'08:00','09:00');
 INSERT INTO academic_schedule_versions(id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,time_basis) VALUES('00000000-0000-4000-8000-000000000830','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000410','00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000820',${day},true,'2020-01-01','LEGACY_UTC')`)
const event={eventId:randomUUID(),scheduleId:'00000000-0000-4000-8000-000000000830',date,effectVerified:true,actorMappingVerified:true,snapshotMatched:true,actualEffects:['610','611','612'].map(n=>({studentId:'00000000-0000-4000-8000-000000000'+n,status:'PRESENT'}))}
const original=JSON.stringify(event);let calls=0
const adapter={
 async verify(source){return source.eventId===event.eventId ? structuredClone(event) : null},
 async submit(payload){calls++;const response=await fetch(base+'/api/v1/attendance',{method:'POST',headers:{origin:'http://127.0.0.1:5173','content-type':'application/json',cookie,'x-csrf-token':csrf},body:JSON.stringify(payload)});return {status:response.status}},
 async read(scheduleId,when){const response=await fetch(base+'/api/v1/attendance/preview?scheduleId='+scheduleId+'&date='+when,{headers:{cookie}});if(response.status!==200)throw Error('Shadow read failed');return (await response.json()).data.records.map(({studentId,status})=>({studentId,status}))}
}
if((await replayVerifiedEvent(event,{...adapter,verify:async()=>null})).outcome!=='UNCOMPARABLE'||calls!==0)throw Error('Unverified source was replayed')
if((await replayVerifiedEvent(event,{...adapter,verify:async()=>({...event,actorMappingVerified:false})})).outcome!=='UNCOMPARABLE'||calls!==0)throw Error('Unmapped actor was replayed')
if((await replayVerifiedEvent(event,{...adapter,submit:async()=>{throw new Error('synthetic timeout')}})).outcome!=='RETRYABLE_UNKNOWN')throw Error('Ambiguous failure was not retained for retry')
if((await replayVerifiedEvent(event,{...adapter,submit:async()=>({status:409})})).outcome!=='UNCOMPARABLE')throw Error('Rejected replay was misclassified')
const result=await replayVerifiedEvent(event,adapter),replay=await replayVerifiedEvent(event,adapter)
if(result.outcome!=='MATCH'||result.compared!==3||replay.outcome!=='MATCH'||calls!==2)throw Error('Shadow replay/idempotency mismatch')
if(compareEffects(event.actualEffects,[...event.actualEffects.slice(0,2)]).outcome!=='MISMATCH')throw Error('Mismatch not detected')
if(JSON.stringify(event)!==original)throw Error('Source event changed')
sql(`DO $$ BEGIN IF (SELECT count(*) FROM academic_attendance_sessions)<>1 OR (SELECT count(*) FROM academic_attendance_records)<>3 THEN RAISE EXCEPTION 'Shadow target effects mismatch'; END IF; END $$`)
console.log('V1 synthetic shadow pilot: isolated target, actual effects, idempotency and unknown coverage passed.')
