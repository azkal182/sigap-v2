import { readFile } from 'node:fs/promises'
import Ajv from 'ajv/dist/2020.js'
import { parse } from 'yaml'
const base = process.argv[2]
if (!base || !/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Error('Only a loopback test server is accepted')
const spec = parse(await readFile(new URL('./openapi.yaml', import.meta.url), 'utf8'))
const ajv = new Ajv({ strict: false, validateFormats: false })
const origin = 'http://127.0.0.1:5173'
const login = await fetch(`${base}/api/v1/auth/login`, {method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({username:'both',password:'synthetic-only-password'})})
if (login.status !== 200) throw new Error('Synthetic login failed')
const cookie=login.headers.get('set-cookie').split(';')[0]
const csrf=(await login.json()).data.csrfToken
async function checkList(expected, headers, suffix='') {
 const result=await fetch(`${base}/api/v1/users${suffix}`,{headers})
 if (result.status!==expected) throw new Error(`Unexpected user list status ${result.status}`)
 let descriptor=spec.paths['/api/v1/users'].get.responses[String(result.status)]
 if (descriptor.$ref) descriptor=spec.components.responses[descriptor.$ref.split('/').pop()]
 const validate=ajv.compile({...descriptor.content['application/json'].schema,components:spec.components})
 const data=await result.json()
 if (!validate(data)) throw new Error(`OpenAPI user list mismatch: ${ajv.errorsText(validate.errors)}`)
 if (data.meta.requestId!==result.headers.get('x-request-id')) throw new Error('Request ID mismatch')
}
await checkList(401,{})
await checkList(200,{cookie})
await checkList(400,{cookie},'?page=0')
const op=spec.paths['/api/v1/users/{id}/reset-password'].post
async function check(expected, headers, value) {
 const result=await fetch(`${base}/api/v1/users/00000000-0000-4000-8000-000000000004/reset-password`,{method:'POST',headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify({newPassword:value})})
 if (result.status!==expected) throw new Error(`Unexpected reset status ${result.status}, expected ${expected}`)
 let descriptor=op.responses[String(result.status)]
 if (descriptor.$ref) descriptor=spec.components.responses[descriptor.$ref.split('/').pop()]
 const validate=ajv.compile({...descriptor.content['application/json'].schema,components:spec.components})
 const data=await result.json()
 if (!validate(data)) throw new Error(`OpenAPI reset response mismatch: ${ajv.errorsText(validate.errors)}`)
 if (data.meta.requestId!==result.headers.get('x-request-id')) throw new Error('Request ID mismatch')
}
await check(401,{},'synthetic-contract-password')
await check(403,{cookie},'synthetic-contract-password')
await check(422,{cookie,'x-csrf-token':csrf},'short')
await check(200,{cookie,'x-csrf-token':csrf},'synthetic-contract-password')
const myAccessOp=spec.paths['/api/v1/access/me'].get
async function checkMyAccess(expected,headers) {
 const result=await fetch(`${base}/api/v1/access/me`,{headers})
 if (result.status!==expected) throw new Error(`Unexpected own access status ${result.status}`)
 let descriptor=myAccessOp.responses[String(result.status)]
 if (descriptor.$ref) descriptor=spec.components.responses[descriptor.$ref.split('/').pop()]
 const validate=ajv.compile({...descriptor.content['application/json'].schema,components:spec.components})
 const data=await result.json()
 if (!validate(data)) throw new Error(`OpenAPI own access mismatch: ${ajv.errorsText(validate.errors)}`)
 if (data.meta.requestId!==result.headers.get('x-request-id')) throw new Error('Request ID mismatch')
}
await checkMyAccess(401,{})
await checkMyAccess(200,{cookie})
const catalogOp=spec.paths['/api/v1/admin/catalog/{kind}'].get
async function checkCatalog(expected,headers,kind) {
 const result=await fetch(`${base}/api/v1/admin/catalog/${kind}`,{headers})
 if (result.status!==expected) throw new Error(`Unexpected catalog status ${result.status}`)
 let descriptor=catalogOp.responses[String(result.status)]
 if (descriptor.$ref) descriptor=spec.components.responses[descriptor.$ref.split('/').pop()]
 const validate=ajv.compile({...descriptor.content['application/json'].schema,components:spec.components})
 const data=await result.json()
 if (!validate(data)) throw new Error(`OpenAPI catalog mismatch: ${ajv.errorsText(validate.errors)}`)
 if (data.meta.requestId!==result.headers.get('x-request-id')) throw new Error('Request ID mismatch')
}
await checkCatalog(401,{},'roles')
await checkCatalog(200,{cookie},'roles')
await checkCatalog(200,{cookie},'permissions')
await checkCatalog(200,{cookie},'dormitories')
await checkCatalog(404,{cookie},'unknown')
const createOp=spec.paths['/api/v1/users'].post
async function checkCreate(expected,headers,body) {
 const result=await fetch(`${base}/api/v1/users`,{method:'POST',headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(body)})
 if (result.status!==expected) throw new Error(`Unexpected create status ${result.status}`)
 let descriptor=createOp.responses[String(result.status)]
 if (descriptor.$ref) descriptor=spec.components.responses[descriptor.$ref.split('/').pop()]
 const validate=ajv.compile({...descriptor.content['application/json'].schema,components:spec.components})
 const data=await result.json()
 if (!validate(data)) throw new Error(`OpenAPI user create mismatch: ${ajv.errorsText(validate.errors)}`)
 if (data.meta.requestId!==result.headers.get('x-request-id')) throw new Error('Request ID mismatch')
 if (expected===201 && !result.headers.get('location')?.endsWith(data.data.id)) throw new Error('Location mismatch')
}
const createBody={username:'contract-new-user',name:'Synthetic Contract',password:'synthetic-contract-password',roleId:'00000000-0000-4000-8000-000000000101'}
await checkCreate(401,{},createBody)
await checkCreate(403,{cookie},createBody)
await checkCreate(422,{cookie,'x-csrf-token':csrf},{...createBody,password:'short'})
await checkCreate(201,{cookie,'x-csrf-token':csrf},createBody)
await checkCreate(409,{cookie,'x-csrf-token':csrf},createBody)
async function checkRole(method,expected,headers,body,id) {
 const key=id?'/api/v1/roles/{id}':'/api/v1/roles'
 const url=`${base}/api/v1/roles${id?'/'+id:''}`
 const result=await fetch(url,{method:method.toUpperCase(),headers:{origin,...(body?{'content-type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})})
 if (result.status!==expected) throw new Error(`Unexpected role ${method} status ${result.status}`)
 let descriptor=spec.paths[key][method].responses[String(result.status)]
 if (descriptor.$ref) descriptor=spec.components.responses[descriptor.$ref.split('/').pop()]
 const validate=ajv.compile({...descriptor.content['application/json'].schema,components:spec.components})
 const data=await result.json()
 if (!validate(data)) throw new Error(`OpenAPI role mismatch: ${ajv.errorsText(validate.errors)}`)
 if (data.meta.requestId!==result.headers.get('x-request-id')) throw new Error('Request ID mismatch')
 if (method==='post' && expected===201 && !result.headers.get('location')?.endsWith(data.data.id)) throw new Error('Role Location mismatch')
 return data
}
const roleBody={name:'Synthetic Contract Role',permissionIds:[],dormitoryIds:[]}
await checkRole('post',401,{},roleBody)
await checkRole('post',403,{cookie},roleBody)
const newRole=await checkRole('post',201,{cookie,'x-csrf-token':csrf},roleBody)
await checkRole('post',409,{cookie,'x-csrf-token':csrf},roleBody)
await checkRole('get',200,{cookie},null,newRole.data.id)
await checkRole('put',200,{cookie,'x-csrf-token':csrf},{...roleBody,name:'Synthetic Renamed Role'},newRole.data.id)
await checkRole('delete',403,{cookie},null,newRole.data.id)
await checkRole('delete',200,{cookie,'x-csrf-token':csrf},null,newRole.data.id)
await checkRole('get',404,{cookie},null,newRole.data.id)
const accessOp=spec.paths['/api/v1/users/{id}/access'].put
async function checkAccess(expected,headers,body,id='00000000-0000-4000-8000-000000000004') {
 const result=await fetch(`${base}/api/v1/users/${id}/access`,{method:'PUT',headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(body)})
 if (result.status!==expected) throw new Error(`Unexpected access status ${result.status}`)
 let descriptor=accessOp.responses[String(result.status)]
 if (descriptor.$ref) descriptor=spec.components.responses[descriptor.$ref.split('/').pop()]
 const validate=ajv.compile({...descriptor.content['application/json'].schema,components:spec.components})
 const data=await result.json()
 if (!validate(data)) throw new Error(`OpenAPI user access mismatch: ${ajv.errorsText(validate.errors)}`)
 if (data.meta.requestId!==result.headers.get('x-request-id')) throw new Error('Request ID mismatch')
}
const accessBody={roleId:'00000000-0000-4000-8000-000000000101',groups:[],dormitoryIds:[],permissionOverrides:[]}
await checkAccess(401,{},accessBody)
await checkAccess(403,{cookie},accessBody)
await checkAccess(200,{cookie,'x-csrf-token':csrf},accessBody)
const detailOp=spec.paths['/api/v1/users/{id}'].get
async function checkDetail(expected, headers, id) {
 const result=await fetch(`${base}/api/v1/users/${id}`,{headers})
 if (result.status!==expected) throw new Error(`Unexpected detail status ${result.status}`)
 let descriptor=detailOp.responses[String(result.status)]
 if (descriptor.$ref) descriptor=spec.components.responses[descriptor.$ref.split('/').pop()]
 const validate=ajv.compile({...descriptor.content['application/json'].schema,components:spec.components})
 const data=await result.json()
 if (!validate(data)) throw new Error(`OpenAPI user detail mismatch: ${ajv.errorsText(validate.errors)}`)
 if (data.meta.requestId!==result.headers.get('x-request-id')) throw new Error('Request ID mismatch')
}
await checkDetail(401,{},'00000000-0000-4000-8000-000000000004')
await checkDetail(200,{cookie},'00000000-0000-4000-8000-000000000004')
await checkDetail(404,{cookie},'00000000-0000-4000-8000-000000000999')
const updateOp=spec.paths['/api/v1/users/{id}'].patch
async function checkUpdate(expected, headers, body) {
 const result=await fetch(`${base}/api/v1/users/00000000-0000-4000-8000-000000000004`,{method:'PATCH',headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(body)})
 if (result.status!==expected) throw new Error(`Unexpected update status ${result.status}`)
 let descriptor=updateOp.responses[String(result.status)]
 if (descriptor.$ref) descriptor=spec.components.responses[descriptor.$ref.split('/').pop()]
 const validate=ajv.compile({...descriptor.content['application/json'].schema,components:spec.components})
 const data=await result.json()
 if (!validate(data)) throw new Error(`OpenAPI update mismatch: ${ajv.errorsText(validate.errors)}`)
 if (data.meta.requestId!==result.headers.get('x-request-id')) throw new Error('Request ID mismatch')
}
await checkUpdate(401,{}, {enabled:true})
await checkUpdate(403,{cookie}, {enabled:true})
await checkUpdate(400,{cookie,'x-csrf-token':csrf}, {})
await checkUpdate(200,{cookie,'x-csrf-token':csrf}, {enabled:true})
console.log('V0a OpenAPI runtime responses conform.')
