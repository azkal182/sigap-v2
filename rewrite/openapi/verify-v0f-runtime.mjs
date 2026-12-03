import {readFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import Ajv from 'ajv/dist/2020.js'
import {parse} from 'yaml'
const base=process.argv[2], container=process.argv[3]
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error('Loopback only')
const spec=parse(await readFile(new URL('./openapi.yaml',import.meta.url),'utf8'))
const ajv=new Ajv({strict:false,validateFormats:false})
function sql(q){execFileSync('docker',['exec','-i',container,'psql','-U','sigap_test','-d','sigap_test','-v','ON_ERROR_STOP=1','-q'],{input:q,stdio:['pipe','ignore','pipe']})}
async function login(username,password='synthetic-only-password'){
 const r=await fetch(base+'/api/v1/auth/login',{method:'POST',headers:{origin:'http://127.0.0.1:5173','content-type':'application/json'},body:JSON.stringify({username,password})})
 if(r.status!==200)throw Error('login failed'); return {cookie:r.headers.get('set-cookie').split(';')[0],csrf:(await r.json()).data.csrfToken}
}
async function check(template,path,method,expected,session,body){
 const headers={origin:'http://127.0.0.1:5173',cookie:session.cookie,'x-csrf-token':session.csrf,'content-type':'application/json'}
 const r=await fetch(base+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})})
 let d=spec.paths[template][method.toLowerCase()].responses[String(r.status)]
 if(!d)throw Error(`Undocumented status ${r.status}`)
 if(d.$ref)d=spec.components.responses[d.$ref.split('/').pop()]
 const p=await r.json(), validate=ajv.compile({...d.content['application/json'].schema,components:spec.components})
 if(!validate(p))throw Error(ajv.errorsText(validate.errors))
 if(r.status!==expected)throw Error(`Expected ${expected}, got ${r.status} ${p.error?.code}`)
 return p
}
const admin=await login('allowed'), restricted=await login('partial')
const own=await check('/api/v1/access/me','/api/v1/access/me','GET',200,admin)
if(!own.data.allDormitories)throw Error('missing full scope')
const role=await check('/api/v1/roles','/api/v1/roles','POST',201,admin,{name:'V0f synthetic role',permissionIds:[]})
const roleId=role.data.id
await check('/api/v1/roles','/api/v1/roles','POST',400,admin,{name:'V0f bad role',permissionIds:[],dormitoryIds:['00000000-0000-4000-8000-000000000301']})
await check('/api/v1/users','/api/v1/users','POST',403,admin,{username:'v0f-bad-full',name:'Synthetic',password:'synthetic-new-user-password',roleId,groups:['PUTRA'],dormitoryIds:[],permissionOverrides:[],allDormitories:true})
const create={username:'v0f-target',name:'Synthetic',password:'synthetic-new-user-password',roleId,groups:['PUTRA','PUTRI'],dormitoryIds:['00000000-0000-4000-8000-000000000301'],permissionOverrides:[],allDormitories:false,enabled:true}
const limited=(await check('/api/v1/users','/api/v1/users','POST',201,restricted,{...create,username:'v0f-limited',groups:['PUTRA']})).data.id
sql(`INSERT INTO access_scope_review(user_id,dormitory_id,reason) VALUES ('${limited}','00000000-0000-4000-8000-000000000302','GROUP_NOT_ASSIGNED')`)
const limitedDetail=await check('/api/v1/users/{id}',`/api/v1/users/${limited}`,'GET',200,restricted)
if(limitedDetail.data.scopeReview.length)throw Error('review leaked beyond scope')
const adminLimitedDetail=await check('/api/v1/users/{id}',`/api/v1/users/${limited}`,'GET',200,admin)
if(adminLimitedDetail.data.scopeReview.length!==1)throw Error('review hidden from full scope')
const target=(await check('/api/v1/users','/api/v1/users','POST',201,admin,create)).data.id
await check('/api/v1/users','/api/v1/users','POST',403,restricted,{...create,username:'v0f-denied',groups:['PUTRA'],allDormitories:true})
sql(`INSERT INTO access_scope_review(user_id,dormitory_id,reason) VALUES ('${target}','00000000-0000-4000-8000-000000000302','GROUP_NOT_ASSIGNED')`)
let detail=await check('/api/v1/users/{id}',`/api/v1/users/${target}`,'GET',200,admin)
if(detail.data.allDormitories!==false || detail.data.scopeReview.length!==1)throw Error('review missing')
await check('/api/v1/users/{id}/access',`/api/v1/users/${target}/access`,'PUT',403,admin,{roleId,groups:['PUTRA'],dormitoryIds:['00000000-0000-4000-8000-000000000302'],permissionOverrides:[],allDormitories:false})
const set={roleId,groups:['PUTRA','PUTRI'],dormitoryIds:['00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000302'],permissionOverrides:[],allDormitories:true}
await check('/api/v1/users/{id}/access',`/api/v1/users/${target}/access`,'PUT',200,admin,set)
detail=await check('/api/v1/users/{id}',`/api/v1/users/${target}`,'GET',200,admin)
if(!detail.data.allDormitories || detail.data.scopeReview.length)throw Error('scope or review not updated')
await check('/api/v1/users/{id}/access',`/api/v1/users/${target}/access`,'PUT',200,admin,{roleId,groups:['PUTRA','PUTRI'],dormitoryIds:set.dormitoryIds,permissionOverrides:[]})
detail=await check('/api/v1/users/{id}',`/api/v1/users/${target}`,'GET',200,admin)
if(!detail.data.allDormitories)throw Error('omitted full scope changed')
const targetSession=await login('v0f-target','synthetic-new-user-password')
sql("INSERT INTO academic_dormitories(id,name,group_scope) VALUES ('00000000-0000-4000-8000-000000000303','Synthetic C','PUTRA')")
const own2=await check('/api/v1/access/me','/api/v1/access/me','GET',200,targetSession)
if(!own2.data.dormitories.some(x=>x.id==='00000000-0000-4000-8000-000000000303'))throw Error('new dorm missing')
console.log('V0f runtime contract, delegation, review and new dorm passed.')
