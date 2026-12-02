import { readFile } from 'node:fs/promises'
import Ajv from 'ajv/dist/2020.js'
import { parse } from 'yaml'
const base = process.argv[2]
if (!base || !/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Error('Only a loopback test server is accepted')
const spec = parse(await readFile(new URL('./openapi.yaml', import.meta.url), 'utf8'))
const ajv = new Ajv({ strict: false, validateFormats: false })
async function check(path, actualPath, headers = {}) {
  const response = await fetch(base + actualPath, { headers, redirect: 'manual' })
  let descriptor = spec.paths[path].get.responses[String(response.status)]
  if (!descriptor) throw new Error(`Undocumented response ${path} ${response.status}`)
  if (descriptor.$ref) descriptor = spec.components.responses[descriptor.$ref.split('/').pop()]
  const schema = descriptor.content['application/json'].schema
  const validate = ajv.compile({ ...schema, components: spec.components })
  const payload = await response.json()
  if (!validate(payload)) throw new Error(`OpenAPI mismatch ${path}: ${ajv.errorsText(validate.errors)}`)
  if (payload.meta.requestId !== response.headers.get('x-request-id')) throw new Error('requestId mismatch')
  return response.status
}
const origin='http://127.0.0.1:5173'
const login=await fetch(base+'/api/v1/auth/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({username:'allowed',password:'synthetic-only-password'})})
if (login.status !== 200) throw new Error('Synthetic login failed')
const cookie=login.headers.get('set-cookie').split(';')[0]
const detail='/api/v1/students/{id}'
if (await check('/api/v1/students','/api/v1/students') !== 401) throw new Error('Expected 401')
if (await check('/api/v1/students','/api/v1/students',{cookie}) !== 200) throw new Error('Expected 200')
if (await check(detail,'/api/v1/students/00000000-0000-4000-8000-000000000601',{cookie}) !== 200) throw new Error('Expected detail 200')
if (await check(detail,'/api/v1/students/00000000-0000-4000-8000-000000000602',{cookie}) !== 404) throw new Error('Expected detail 404')
console.log('V0 OpenAPI runtime responses conform.')
