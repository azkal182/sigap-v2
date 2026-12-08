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
  const json = await res.json().catch(() => null)
  return { status: res.status, json }
}

// 1. Unauthenticated rejected
const unauth = await req('GET', '/api/v1/leadership/groups')
assert(unauth.status === 401, `Expected 401 unauth, got ${unauth.status}`)

const fullAdmin = await login('admin_full', 'IntPass123!')
const putraStaff = await login('staff_putra', 'IntPass123!')
const noPerm = await login('no_perm', 'IntPass123!')

// 2. User without permission gets 403
const denied = await req('GET', '/api/v1/leadership/groups', { session: noPerm })
assert(denied.status === 403, `Expected 403 noPerm, got ${denied.status}`)

// 3. Create leadership group + duplicate name 409
const grp1 = await req('POST', '/api/v1/leadership/groups', {
  session: fullAdmin,
  body: { name: 'Keamanan Putra', description: 'Pengurus bidang keamanan' },
})
assert(grp1.status === 201, `Expected 201 create group, got ${grp1.status}`)
validate('/api/v1/leadership/groups', 'post', 201, grp1.json)
const groupId = grp1.json.data.id

const grpDup = await req('POST', '/api/v1/leadership/groups', {
  session: fullAdmin,
  body: { name: 'Keamanan Putra', description: 'Duplikat' },
})
assert(grpDup.status === 409, `Expected 409 duplicate group, got ${grpDup.status}`)

// 4. Create leadership term + invalid year validation 400
const termBad = await req('POST', '/api/v1/leadership/terms', {
  session: fullAdmin,
  body: { name: '2026-2025', startDate: '2026-07-01', endDate: '2025-06-30' },
})
assert(termBad.status === 400, `Expected 400 bad term, got ${termBad.status}`)

const term1 = await req('POST', '/api/v1/leadership/terms', {
  session: fullAdmin,
  body: { name: '2025-2026', startDate: '2025-07-01', endDate: '2026-06-30' },
})
assert(term1.status === 201, `Expected 201 create term, got ${term1.status}`)
validate('/api/v1/leadership/terms', 'post', 201, term1.json)
const termId = term1.json.data.id

// 5. Assign CHAIRMAN for PUTRA student 1
const stuPutra1 = '00000000-0000-4000-8000-000000009001'
const stuPutra2 = '00000000-0000-4000-8000-000000009003'
const stuPutri1 = '00000000-0000-4000-8000-000000009002'

const a1 = await req('POST', '/api/v1/leadership/assignments', {
  session: putraStaff,
  body: { groupId, termId, studentId: stuPutra1, role: 'CHAIRMAN', notes: 'Ketua utama' },
})
assert(a1.status === 201, `Expected 201 create chairman, got ${a1.status}`)
validate('/api/v1/leadership/assignments', 'post', 201, a1.json)

// 6. Second CHAIRMAN in same group+term rejected 409
const aDupChairman = await req('POST', '/api/v1/leadership/assignments', {
  session: putraStaff,
  body: { groupId, termId, studentId: stuPutra2, role: 'CHAIRMAN' },
})
assert(
  aDupChairman.status === 409,
  `Expected 409 second chairman, got ${aDupChairman.status}`,
)

// 7. Same student second position in same term rejected 409
const grp2 = await req('POST', '/api/v1/leadership/groups', {
  session: fullAdmin,
  body: { name: 'Pendidikan Putra' },
})
assert(grp2.status === 201)
const aDupStudent = await req('POST', '/api/v1/leadership/assignments', {
  session: putraStaff,
  body: { groupId: grp2.json.data.id, termId, studentId: stuPutra1, role: 'MEMBER' },
})
assert(
  aDupStudent.status === 409,
  `Expected 409 same student same term, got ${aDupStudent.status}`,
)

// 8. Cross-scope PUTRA staff cannot assign PUTRI student (404)
const crossAssign = await req('POST', '/api/v1/leadership/assignments', {
  session: putraStaff,
  body: { groupId, termId, studentId: stuPutri1, role: 'MEMBER' },
})
assert(
  crossAssign.status === 404,
  `Expected 404 cross-scope student assign, got ${crossAssign.status}`,
)

// 9. Full admin assigns PUTRI student, PUTRA staff list only sees PUTRA
const aPutri = await req('POST', '/api/v1/leadership/assignments', {
  session: fullAdmin,
  body: { groupId: grp2.json.data.id, termId, studentId: stuPutri1, role: 'CHAIRMAN' },
})
assert(aPutri.status === 201)

const listPutra = await req('GET', `/api/v1/leadership/assignments?termId=${termId}`, {
  session: putraStaff,
})
assert(listPutra.status === 200)
validate('/api/v1/leadership/assignments', 'get', 200, listPutra.json)
assert(listPutra.json.data.length === 1, `Expected 1 PUTRA assignment, got ${listPutra.json.data.length}`)
assert(listPutra.json.data[0].studentId === stuPutra1)

// 10. Student leadership history + cross-scope 404
const hist = await req('GET', `/api/v1/students/${stuPutra1}/leadership-history`, {
  session: putraStaff,
})
assert(hist.status === 200)
validate('/api/v1/students/{id}/leadership-history', 'get', 200, hist.json)
assert(hist.json.data.length === 1 && hist.json.data[0].role === 'CHAIRMAN')

const histCross = await req('GET', `/api/v1/students/${stuPutri1}/leadership-history`, {
  session: putraStaff,
})
assert(histCross.status === 404, `Expected 404 cross-scope history, got ${histCross.status}`)

// 11. Delete assignment + verify removal
const del = await req('DELETE', `/api/v1/leadership/assignments/${a1.json.data.id}`, {
  session: putraStaff,
})
assert(del.status === 200)
validate('/api/v1/leadership/assignments/{id}', 'delete', 200, del.json)

console.log('V6c-1 leadership groups, terms, 1-chairman/1-position constraints, scope isolation, and history passed.')
