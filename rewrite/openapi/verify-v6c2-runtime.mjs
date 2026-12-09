import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import Ajv from 'ajv'
import YAML from 'yaml'

const base = process.argv[2]
const origin = 'http://127.0.0.1:5173'
const here = dirname(fileURLToPath(import.meta.url))
const spec = YAML.parse(readFileSync(join(here, 'openapi.yaml'), 'utf8'))
const ajv = new Ajv({ allErrors: true, strict: false })
for (const [name, schema] of Object.entries(spec.components.schemas)) {
  ajv.addSchema(schema, `#/components/schemas/${name}`)
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg)
}

function validate(pathKey, method, status, body) {
  const op = spec.paths[pathKey]?.[method]
  assert(op, `Missing OpenAPI op ${method.toUpperCase()} ${pathKey}`)
  const resp = op.responses[String(status)]
  assert(resp, `Missing OpenAPI response ${status} for ${method.toUpperCase()} ${pathKey}`)
  const schema = resp.content?.['application/json']?.schema
  if (!schema) return
  const fn = ajv.compile(schema)
  if (!fn(body)) {
    throw new Error(
      `Schema mismatch ${method.toUpperCase()} ${pathKey} ${status}: ${JSON.stringify(fn.errors)}`,
    )
  }
}

async function login(username, password) {
  const res = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ username, password }),
  })
  assert(res.status === 200, `Login failed for ${username}: ${res.status}`)
  const cookie = res.headers.get('set-cookie').split(';')[0]
  const body = await res.json()
  return { cookie, csrf: body.data.csrfToken }
}

async function req(method, path, { session, body } = {}) {
  const headers = {}
  if (session) {
    headers.Cookie = session.cookie
    if (method !== 'GET') {
      headers.Origin = origin
      headers['X-CSRF-Token'] = session.csrf
    }
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {}
  return { status: res.status, json, text }
}

// 1. Unauthenticated admin rejected 401
const unauth = await req('GET', '/api/v1/admin/surveys/periods')
assert(unauth.status === 401, `Expected 401 unauth, got ${unauth.status}`)

// 2. Public active survey returns null before any period is activated
const activeEmpty = await req('GET', '/api/v1/public/surveys/active')
assert(activeEmpty.status === 200 && activeEmpty.json.data === null)

const fullAdmin = await login('admin_full', 'IntPass123!')
const putraAdmin = await login('admin_putra', 'IntPass123!')

// 3. Partial scope admin cannot create global survey period (403)
const tpl = {
  version: 1,
  title: 'Survei Semester Ganjil',
  fields: [
    { key: 'q_teaching', label: 'Kualitas Pengajaran', type: 'rating_5', required: true },
    { key: 'q_optional', label: 'Fasilitas Opsional', type: 'rating_5', required: false },
    { key: 'q_nps', label: 'Rekomendasi', type: 'nps_11', required: false },
    { key: 'q_note', label: 'Saran', type: 'text_long', required: false },
  ],
}
const partialCreate = await req('POST', '/api/v1/admin/surveys/periods', {
  session: putraAdmin,
  body: { name: 'Periode Parsial', template: tpl },
})
assert(partialCreate.status === 403, `Expected 403 partial create, got ${partialCreate.status}`)

// 4. Reject excluded 'file' field type (Audit #5b), then full admin creates & activates survey period
const badFileTpl = await req('POST', '/api/v1/admin/surveys/periods', {
  session: fullAdmin,
  body: {
    name: 'Periode File Ditolak',
    template: { version: 1, title: 'File', fields: [{ key: 'f1', label: 'KK', type: 'file' }] },
  },
})
assert(badFileTpl.status === 400, `Expected 400 excluded file field, got ${badFileTpl.status}`)

const p1 = await req('POST', '/api/v1/admin/surveys/periods', {
  session: fullAdmin,
  body: { name: 'Survei 2026 Ganjil', template: tpl },
})
assert(p1.status === 201, `Expected 201 create period, got ${p1.status}`)
validate('/api/v1/admin/surveys/periods', 'post', 201, p1.json)
const periodId = p1.json.data.id

// Submitting to inactive period rejected 409
const subInactive = await req('POST', `/api/v1/public/surveys/${periodId}/responses`, {
  body: { nis: '2026001', answers: { q_teaching: 5 } },
})
assert(subInactive.status === 409, `Expected 409 inactive period, got ${subInactive.status}`)

const act = await req('POST', `/api/v1/admin/surveys/periods/${periodId}/activate`, {
  session: fullAdmin,
})
assert(act.status === 200 && act.json.data.isActive === true)
validate('/api/v1/admin/surveys/periods/{id}/activate', 'post', 200, act.json)

// 5. Public active survey + student lookup (minimal fields, no sensitive data)
const activeNow = await req('GET', '/api/v1/public/surveys/active')
assert(activeNow.status === 200 && activeNow.json.data.id === periodId)
validate('/api/v1/public/surveys/active', 'get', 200, activeNow.json)

const lookup = await req('GET', '/api/v1/public/surveys/students/lookup?nis=2026001')
assert(lookup.status === 200 && lookup.json.data.alreadySubmitted === false)
validate('/api/v1/public/surveys/students/lookup', 'get', 200, lookup.json)

// 6. Public submissions: student 1 answers optional field + formula comment; student 2 skips optional field
const s1 = await req('POST', `/api/v1/public/surveys/${periodId}/responses`, {
  body: {
    nis: '2026001',
    answers: { q_teaching: 5, q_optional: 4, q_nps: 10, q_note: '=FormulaComment' },
  },
})
assert(s1.status === 201, `Expected 201 submit s1, got ${s1.status}`)
validate('/api/v1/public/surveys/{id}/responses', 'post', 201, s1.json)

// Duplicate submission rejected 409
const s1Dup = await req('POST', `/api/v1/public/surveys/${periodId}/responses`, {
  body: { nis: '2026001', answers: { q_teaching: 5 } },
})
assert(s1Dup.status === 409, `Expected 409 duplicate submit, got ${s1Dup.status}`)

const s2 = await req('POST', `/api/v1/public/surveys/${periodId}/responses`, {
  body: { nis: '2026002', answers: { q_teaching: 3 } },
})
assert(s2.status === 201, `Expected 201 submit s2, got ${s2.status}`)

// 7. Stats verify: optional rating field average = 4.0 (answeredCount = 1, NOT divided by 2!)
const statsFull = await req('GET', `/api/v1/admin/surveys/periods/${periodId}/stats`, {
  session: fullAdmin,
})
assert(statsFull.status === 200)
validate('/api/v1/admin/surveys/periods/{id}/stats', 'get', 200, statsFull.json)
assert(statsFull.json.data.totalResponses === 2)
const optStat = statsFull.json.data.ratingFields.find((f) => f.key === 'q_optional')
assert(optStat.answeredCount === 1 && optStat.average === 4, `Unexpected optional stat: ${JSON.stringify(optStat)}`)

// Scope isolation: PUTRA-only admin sees only 1 response (student 2026001)
const statsPutra = await req('GET', `/api/v1/admin/surveys/periods/${periodId}/stats`, {
  session: putraAdmin,
})
assert(statsPutra.status === 200 && statsPutra.json.data.totalResponses === 1)

// 8. Authenticated comments CSV neutralizes formula injection
const csvRes = await req('GET', `/api/v1/admin/surveys/periods/${periodId}/comments.csv`, {
  session: fullAdmin,
})
assert(csvRes.status === 200)
assert(csvRes.text.includes("'=FormulaComment"), `Expected neutralized CSV formula, got: ${csvRes.text}`)

console.log('V6c-2 survey periods, activation, public NIS lookup/submit (anti-dup), optional-field stats, scope isolation, and safe CSV passed.')
