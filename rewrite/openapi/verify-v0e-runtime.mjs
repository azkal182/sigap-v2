import { readFile } from 'node:fs/promises'
import Ajv from 'ajv/dist/2020.js'
import { parse } from 'yaml'
import { execFileSync } from 'node:child_process'
const base=process.argv[2]
const container=process.argv[3]
function sql(statement) { execFileSync('docker',['exec','-i',container,'psql','-U','sigap_test','-d','sigap_test','-v','ON_ERROR_STOP=1','-q'],{input:statement,stdio:['pipe','ignore','pipe']}) }
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error('Loopback only')
const spec=parse(await readFile(new URL('./openapi.yaml',import.meta.url),'utf8'))
const ajv=new Ajv({strict:false,validateFormats:false})
async function login(username) {
 const response=await fetch(base+'/api/v1/auth/login',{method:'POST',headers:{origin:'http://127.0.0.1:5173','content-type':'application/json'},body:JSON.stringify({username,password:'synthetic-only-password'})})
 if(response.status!==200) throw Error('login failed')
 return response.headers.get('set-cookie').split(';')[0]
}
async function check(template,path,expected,cookie) {
 const response=await fetch(base+path,{headers:cookie?{cookie}:{}})
 let d=spec.paths[template].get.responses[String(response.status)]
 if(!d) throw Error(`Undocumented response ${response.status}`)
 if(d.$ref) d=spec.components.responses[d.$ref.split('/').pop()]
 const payload=await response.json()
 const validate=ajv.compile({...d.content['application/json'].schema,components:spec.components})
 if(!validate(payload)) throw Error(ajv.errorsText(validate.errors))
 if(response.status!==expected) throw Error(`Expected ${expected}, got ${response.status}`)
 if(payload.meta.requestId!==response.headers.get('x-request-id')) throw Error('request ID mismatch')
 if(JSON.stringify(payload).includes('should-never-appear')) throw Error('sensitive details leaked')
 return payload
}
const list='/api/v1/audit-events', detail=list+'/{id}', id='00000000-0000-4000-8000-000000000901'
await check(list,list,401)
const allowed=await login('allowed'), partial=await login('partial'), denied=await login('denied')
await check(list,list,403,partial)
await check(list,list,403,denied)
const data=await check(list,list+'?action=user.update&outcome=success&targetId=00000000-0000-4000-8000-000000000003',200,allowed)
if(data.data.length!==1 || data.data[0].id!==id) throw Error('filter failed')
await check(list,list+'?from=not-a-date',400,allowed)
await check(detail,list+'/'+id,200,allowed)
await check(detail,list+'/00000000-0000-4000-8000-000000000999',404,allowed)
const queries=await check(list,list+'?action=audit.detail',200,allowed)
if(queries.data.length<2) throw Error('audit access not recorded')
sql("CREATE FUNCTION fail_audit_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$; CREATE TRIGGER audit_fail BEFORE INSERT ON audit_query_events FOR EACH ROW EXECUTE FUNCTION fail_audit_test();")
await check(list,list,503,allowed)
sql('DROP TRIGGER audit_fail ON audit_query_events; DROP FUNCTION fail_audit_test();')
sql("DELETE FROM access_user_dormitories WHERE user_id='00000000-0000-4000-8000-000000000001' AND dormitory_id='00000000-0000-4000-8000-000000000302'")
await check(list,list,403,allowed)
console.log('V0e OpenAPI and authorization runtime responses conform.')
