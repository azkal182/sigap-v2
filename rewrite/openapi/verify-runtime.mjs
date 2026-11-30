import { readFile } from 'node:fs/promises'
import Ajv from 'ajv/dist/2020.js'
import { parse } from 'yaml'

const base = process.argv[2]
if (!base || !/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Error('Only a loopback test server is accepted')
const spec = parse(await readFile(new URL('./openapi.yaml', import.meta.url), 'utf8'))
const ajv = new Ajv({ strict: false, validateFormats: false })
const validators = new Map()
function resolveResponse(response) {
  if (!response.$ref) return response
  const key = response.$ref.replace('#/components/responses/', '')
  if (!spec.components.responses[key]) throw new Error('Invalid response reference')
  return spec.components.responses[key]
}
async function check(path, method, options = {}) {
  const op = spec.paths[path]?.[method]
  if (!op) throw new Error(`Undocumented operation ${method} ${path}`)
  if (op.requestBody && options.body !== undefined) {
    const schema = op.requestBody.content?.['application/json']?.schema
    if (!schema) throw new Error(`No request schema for ${method} ${path}`)
    const key = `${path}:${method}:request`
    if (!validators.has(key)) validators.set(key, ajv.compile({ ...schema, components: spec.components }))
    const validate = validators.get(key)
    if (!validate(JSON.parse(options.body))) throw new Error(`Synthetic request does not match OpenAPI at ${key}: ${ajv.errorsText(validate.errors)}`)
  }
  const result = await fetch(base + path, { method: method.toUpperCase(), ...options, redirect: 'manual' })
  const descriptor = op?.responses?.[String(result.status)]
  if (!descriptor) throw new Error(`Undocumented response for ${method} ${path}: ${result.status}`)
  const response = resolveResponse(descriptor)
  const content = response.content?.['application/json']
  if (!content) throw new Error(`No JSON schema for ${method} ${path}: ${result.status}`)
  const key = `${path}:${method}:${result.status}`
  if (!validators.has(key)) validators.set(key, ajv.compile({ ...content.schema, components: spec.components }))
  const payload = await result.json()
  const validate = validators.get(key)
  if (!validate(payload)) throw new Error(`OpenAPI response mismatch at ${key}: ${ajv.errorsText(validate.errors)}`)
  if (!result.headers.get('x-request-id') || payload.meta.requestId !== result.headers.get('x-request-id')) throw new Error(`Request ID mismatch at ${key}`)
  return { status: result.status, headers: result.headers, body: payload }
}
const origin = 'http://127.0.0.1:5173'
const loginBody = JSON.stringify({ username: 'contract-user', password: 'synthetic-only-password' })
const loginHeaders = { origin, 'content-type': 'application/json' }
await check('/health/live', 'get')
await check('/health/ready', 'get')
await check('/internal/metrics', 'get')
const metrics = await fetch(base + '/internal/metrics', { headers: { authorization: 'Bearer synthetic_token_12345678901234567890' } })
if (metrics.status !== 200 || !metrics.headers.get('content-type')?.startsWith('text/plain')) throw new Error('Metrics response differs from OpenAPI')
await check('/api/v1/auth/me', 'get')
await check('/api/v1/auth/login', 'post', { headers: loginHeaders, body: JSON.stringify({ username: 'contract-user', password: 'wrong' }) })
const login = await check('/api/v1/auth/login', 'post', { headers: loginHeaders, body: loginBody })
if (login.status !== 200) throw new Error('Synthetic login did not succeed')
const cookie = login.headers.get('set-cookie')?.split(';')[0]
if (!cookie || !login.body.data.csrfToken) throw new Error('Missing session or CSRF token')
await check('/api/v1/auth/me', 'get', { headers: { cookie } })
const changeLogin = await check('/api/v1/auth/login', 'post', { headers: loginHeaders, body: JSON.stringify({ username: 'contract-change-user', password: 'synthetic-only-password' }) })
if (changeLogin.status !== 200) throw new Error('Synthetic change-password login failed')
const changeCookie = changeLogin.headers.get('set-cookie')?.split(';')[0]
if (!changeCookie || !changeLogin.body.data.csrfToken) throw new Error('Missing password-change session or CSRF token')
const changeHeaders = { origin, cookie: changeCookie, 'content-type': 'application/json', 'x-csrf-token': changeLogin.body.data.csrfToken }
const changeBody = JSON.stringify({ currentPassword: 'synthetic-only-password', newPassword: 'synthetic-new-password' })
await check('/api/v1/auth/change-password', 'post', { headers: { ...changeHeaders, 'x-csrf-token': 'invalid' }, body: changeBody })
await check('/api/v1/auth/change-password', 'post', { headers: changeHeaders, body: JSON.stringify({ currentPassword: 'wrong', newPassword: 'synthetic-new-password' }) })
await check('/api/v1/auth/change-password', 'post', { headers: changeHeaders, body: JSON.stringify({ currentPassword: 'synthetic-only-password', newPassword: 'short' }) })
await check('/api/v1/auth/change-password', 'post', { headers: changeHeaders, body: changeBody })
await check('/api/v1/auth/logout', 'post', { headers: { origin, cookie, 'x-csrf-token': login.body.data.csrfToken } })
await check('/api/v1/auth/me', 'get', { headers: { cookie } })
console.log('OpenAPI runtime: synthetic health and authentication responses conform.')
