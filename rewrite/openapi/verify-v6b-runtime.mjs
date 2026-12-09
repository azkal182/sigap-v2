import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import Ajv2020 from 'ajv/dist/2020.js'

const [base] = process.argv.slice(2)
if (!base) throw Error('usage: verify-v6b-runtime.mjs <base-url>')

const ORIGIN = 'http://127.0.0.1:5173'
const spec = parse(readFileSync(fileURLToPath(new URL('./openapi.yaml', import.meta.url)), 'utf8'))
const ajv = new Ajv2020({ strict: false, allErrors: true })

const resolve = (schema) => {
  if (!schema || typeof schema !== 'object') return schema
  if (schema.$ref) {
    const key = schema.$ref.replace('#/components/schemas/', '')
    return resolve(spec.components.schemas[key])
  }
  if (Array.isArray(schema)) return schema.map(resolve)
  const out = {}
  for (const [k, v] of Object.entries(schema)) {
    out[k] = k === 'properties'
      ? Object.fromEntries(Object.entries(v).map(([pk, pv]) => [pk, resolve(pv)]))
      : resolve(v)
  }
  return out
}

const validators = new Map()
const validate = (schema, data, label) => {
  if (!validators.has(label)) validators.set(label, ajv.compile(resolve(schema)))
  const fn = validators.get(label)
  if (!fn(data)) throw Error(`${label}: ${ajv.errorsText(fn.errors)}\n${JSON.stringify(data)}`)
}

const check = async (method, template, path, expected, session, body, bearer) => {
  const op = spec.paths[template][method.toLowerCase()]
  const headers = {}
  if (bearer) headers.authorization = `Bearer ${bearer}`
  if (session?.cookie) headers.cookie = session.cookie
  if (method !== 'GET') {
    headers.origin = ORIGIN
    if (session?.csrf) headers['x-csrf-token'] = session.csrf
    if (body !== undefined) headers['content-type'] = 'application/json'
  }
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  const json = text ? JSON.parse(text) : null
  if (res.status !== expected) {
    throw Error(`${method} ${path} expected ${expected}, got ${res.status}: ${text}`)
  }
  const schema = op.responses[String(expected)]?.content?.['application/json']?.schema
  if (schema) validate(schema, json, `${method} ${template} ${expected}`)
  return json
}

const login = async (username, password) => {
  const res = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ username, password }),
  })
  const json = await res.json()
  if (res.status !== 200) throw Error(`login failed for ${username}: ${res.status}`)
  return { cookie: res.headers.get('set-cookie')?.split(';')[0], csrf: json.data.csrfToken }
}

const CLIENTS = '/api/v1/admin/integrations/clients'
const REVOKE = '/api/v1/admin/integrations/clients/{id}/revoke'
const BY_NIS = '/api/v1/integrations/students/by-nis/{nis}'
const BY_MEM = '/api/v1/integrations/students/by-member-id/{memberId}'
const RECIPS = '/api/v1/admin/integrations/recipients'
const TOGGLE = '/api/v1/admin/integrations/recipients/{id}'
const DISPATCH = '/api/v1/admin/integrations/deliveries/dispatch'
const DELIVS = '/api/v1/admin/integrations/deliveries'

const admin = await login('admin.integrasi', 'IntPass123!')
const partial = await login('partial.user', 'IntPass123!')

// 1. Admin full-scope enforcement
await check('GET', CLIENTS, CLIENTS, 401)
await check('GET', CLIENTS, CLIENTS, 403, partial)

// 2. Create PUTRA-only API client and test Bearer lookup by NIS & Member ID
const created = await check('POST', CLIENTS, CLIENTS, 201, admin, {
  name: 'Mobile Putra',
  groupScopes: ['PUTRA'],
  scopes: ['students:read', 'attendance:read', 'progress:read', 'permits:read'],
})
const token = created.data.token
const clientId = created.data.client.id
if (!token.startsWith('sgp_')) throw Error('expected sgp_ token prefix')

// Unauthenticated lookup -> 401
await check('GET', BY_NIS, '/api/v1/integrations/students/by-nis/2026001', 401)

// Valid PUTRA lookup by NIS & memberId (NEVER leaks UKS complaint!)
const byNis = await check('GET', BY_NIS, '/api/v1/integrations/students/by-nis/2026001', 200, null, undefined, token)
if (byNis.data.nis !== '2026001' || byNis.data.activeStatus?.isInHealthUnit !== true || JSON.stringify(byNis).includes('RAHASIA_UKS')) {
  throw Error(`unexpected by-nis response: ${JSON.stringify(byNis)}`)
}
const byMem = await check('GET', BY_MEM, '/api/v1/integrations/students/by-member-id/MEM-001', 200, null, undefined, token)
if (byMem.data.memberId !== 'MEM-001') throw Error(`unexpected by-member-id: ${JSON.stringify(byMem)}`)

// Cross-scope PUTRI student rejected 404
await check('GET', BY_NIS, '/api/v1/integrations/students/by-nis/2026002', 404, null, undefined, token)

// Revoke client -> subsequent Bearer lookup immediately rejected 401
await check('POST', REVOKE, `/api/v1/admin/integrations/clients/${clientId}/revoke`, 200, admin)
await check('GET', BY_NIS, '/api/v1/integrations/students/by-nis/2026001', 401, null, undefined, token)

// 3. Recipients & safe DRY_RUN report dispatch
const rec = await check('POST', RECIPS, RECIPS, 201, admin, {
  name: 'Grup Laporan Putra',
  channel: 'WHATSAPP',
  destination: '6281234567890',
  groupScope: 'PUTRA',
})
if (rec.data.maskedDestination !== '****7890') {
  throw Error(`expected masked destination, got ${rec.data.maskedDestination}`)
}
const disp = await check('POST', DISPATCH, DISPATCH, 200, admin, {
  reportType: 'DAILY_ATTENDANCE',
})
if (disp.data.mode !== 'DRY_RUN' || disp.data.dispatchedCount !== 1) {
  throw Error(`unexpected dispatch result: ${JSON.stringify(disp.data)}`)
}
const delivs = await check('GET', DELIVS, DELIVS, 200, admin)
if (delivs.data.length !== 1 || delivs.data[0].status !== 'SIMULATED') {
  throw Error(`unexpected deliveries: ${JSON.stringify(delivs.data)}`)
}
await check('PATCH', TOGGLE, `/api/v1/admin/integrations/recipients/${rec.data.id}`, 200, admin, { active: false })

// 4. Authenticated CSV exports with formula-injection neutralization
const csvRes = await fetch(`${base}/api/v1/exports/students.csv`, { headers: { cookie: admin.cookie } })
const csvText = await csvRes.text()
if (csvRes.status !== 200 || !csvText.includes('2026001') || !csvText.includes("\"'=FormulaName\"")) {
  throw Error(`unexpected students CSV export: ${csvRes.status} ${csvText}`)
}
const clsCsvRes = await fetch(`${base}/api/v1/exports/classes.csv`, { headers: { cookie: admin.cookie } })
const clsCsvText = await clsCsvRes.text()
if (clsCsvRes.status !== 200 || !clsCsvText.includes('Kelas 1A')) {
  throw Error(`unexpected classes CSV export: ${clsCsvRes.status} ${clsCsvText}`)
}

console.log('V6b API clients, Bearer lookup (with UKS privacy), DRY_RUN distribution, and safe CSV exports passed.')
