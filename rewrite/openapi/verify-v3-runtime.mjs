import { readFile } from 'node:fs/promises'
import Ajv from 'ajv/dist/2020.js'
import { parse } from 'yaml'

const base = process.argv[2]
const today = process.argv[3]
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error('Loopback only')

const spec = parse(await readFile(new URL('./openapi.yaml', import.meta.url), 'utf8'))
const ajv = new Ajv({ strict: false, validateFormats: false })

async function login(username) {
  const response = await fetch(base + '/api/v1/auth/login', {
    method: 'POST',
    headers: { origin: 'http://127.0.0.1:5173', 'content-type': 'application/json' },
    body: JSON.stringify({ username, password: 'synthetic-only-password' }),
  })
  if (response.status !== 200) throw Error(`login failed for ${username}`)
  const payload = await response.json()
  return {
    cookie: response.headers.get('set-cookie').split(';')[0],
    csrf: payload.data.csrfToken,
  }
}

async function check(method, template, path, expected, auth, body = null) {
  const headers = {}
  if (auth?.cookie) headers.cookie = auth.cookie
  if (method !== 'GET' && auth?.csrf) {
    headers.origin = 'http://127.0.0.1:5173'
    headers['x-csrf-token'] = auth.csrf
    headers['content-type'] = 'application/json'
  }
  const response = await fetch(base + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  })
  const op = spec.paths[template][method.toLowerCase()]
  let d = op.responses[String(response.status)]
  if (!d) throw Error(`Undocumented response ${method} ${template} -> ${response.status}`)
  if (d.$ref) d = spec.components.responses[d.$ref.split('/').pop()]
  const payload = await response.json()
  const validate = ajv.compile({ ...d.content['application/json'].schema, components: spec.components })
  if (!validate(payload)) throw Error(`${method} ${path}: ${ajv.errorsText(validate.errors)}`)
  if (response.status !== expected) throw Error(`${method} ${path}: expected ${expected}, got ${response.status}`)
  if (payload.meta.requestId !== response.headers.get('x-request-id')) throw Error('request ID mismatch')
  return payload
}

const PASSES = '/api/v1/security/gate-passes'
const RETURN_TPL = '/api/v1/security/gate-passes/{id}/return'
const EXTEND_TPL = '/api/v1/security/gate-passes/{id}/extend'
const CORRECT_TPL = '/api/v1/security/gate-passes/{id}'
const PREVIEW = '/api/v1/attendance/preview'

const STUDENT_1 = '00000000-0000-4000-8000-000000009001'
const STUDENT_PUTRI = '00000000-0000-4000-8000-000000009002'
const SCHED_1 = '00000000-0000-4000-8000-000000003001'

await check('GET', PASSES, PASSES, 401)

const guard = await login('guard_putra')
const teacher = await login('teacher_putra')
const outsider = await login('outsider')

// Outsider gets 403
await check('GET', PASSES, PASSES, 403, outsider)

// Cross-scope departure (PUTRA guard trying to record PUTRI student) -> 404
await check('POST', PASSES, PASSES, 404, guard, {
  studentId: STUDENT_PUTRI,
  destination: 'Rumah',
})

// 1. Record departure for STUDENT_1 with expectedReturnAt in the past -> isOverdue=true
const departedAt = `${today}T06:00:00+07:00`
const expectedReturnAt = `${today}T06:30:00+07:00`
const created = await check('POST', PASSES, PASSES, 201, guard, {
  studentId: STUDENT_1,
  departedAt,
  expectedReturnAt,
  destination: 'Urusan keluarga',
  note: 'Diantar wali',
})
const passId = created.data.id
if (created.data.returnedAt !== null) throw Error('expected unreturned pass')

// Duplicate active departure for same student -> 409
await check('POST', PASSES, PASSES, 409, guard, {
  studentId: STUDENT_1,
  destination: 'Duplikat',
})

// 2. Check V1 attendance preview -> STUDENT_1 automatically defaults to PERMIT from SECURITY_GATE!
const previewWhileOut = await check('GET', PREVIEW, `${PREVIEW}?scheduleId=${SCHED_1}&date=${today}`, 200, teacher)
const recOut = previewWhileOut.data.records.find((r) => r.studentId === STUDENT_1)
if (!recOut || recOut.status !== 'PERMIT' || recOut.defaultSource !== 'SECURITY_GATE' || recOut.permitConflict !== false) {
  throw Error(`expected SECURITY_GATE PERMIT default while out, got ${JSON.stringify(recOut)}`)
}

// 3. List OUT passes
const outList = await check('GET', PASSES, `${PASSES}?state=OUT`, 200, guard)
if (outList.data.length !== 1 || outList.data[0].id !== passId) throw Error('OUT list mismatch')

// 3b. Extend expectedReturnAt on active pass (403 for teacher, 400 when not later, 200 when later -> revision bumps to 1)
await check('POST', EXTEND_TPL, `${PASSES}/${passId}/extend`, 403, teacher, {
  expectedRevision: 0,
  expectedReturnAt: `${today}T10:00:00+07:00`,
})
await check('POST', EXTEND_TPL, `${PASSES}/${passId}/extend`, 400, guard, {
  expectedRevision: 0,
  expectedReturnAt: `${today}T06:20:00+07:00`,
})
const extendedReturnAt = `${today}T09:00:00+07:00`
const extended = await check('POST', EXTEND_TPL, `${PASSES}/${passId}/extend`, 200, guard, {
  expectedRevision: 0,
  expectedReturnAt: extendedReturnAt,
  reason: 'Perpanjang izin pulang ke rumah',
})
if (extended.data.revision !== 1 || !extended.data.expectedReturnAt) throw Error('extend failed')

// 4. Record return at 07:30 WIB (still overlaps 07:00-08:00 slot!) -> revision bumps to 2
const returned = await check('POST', RETURN_TPL, `${PASSES}/${passId}/return`, 200, guard, {
  expectedRevision: 1,
  returnedAt: `${today}T07:30:00+07:00`,
})
if (!returned.data.returnedAt || returned.data.revision !== 2) throw Error('return failed')
// Re-returning -> 409; extending after return -> 409
await check('POST', RETURN_TPL, `${PASSES}/${passId}/return`, 409, guard, {
  expectedRevision: 2,
})
await check('POST', EXTEND_TPL, `${PASSES}/${passId}/extend`, 409, guard, {
  expectedRevision: 2,
  expectedReturnAt: `${today}T12:00:00+07:00`,
})

// 5. Correct pass returnedAt to 06:45 WIB (before 07:00 slot starts!) -> preview no longer defaults to PERMIT
await check('PATCH', CORRECT_TPL, `${PASSES}/${passId}`, 409, guard, {
  expectedRevision: 0,
  departedAt,
  expectedReturnAt,
  returnedAt: `${today}T06:45:00+07:00`,
  destination: 'Urusan keluarga',
  reason: 'Stale revision check',
})
const corrected = await check('PATCH', CORRECT_TPL, `${PASSES}/${passId}`, 200, guard, {
  expectedRevision: 2,
  departedAt,
  expectedReturnAt: extendedReturnAt,
  returnedAt: `${today}T06:45:00+07:00`,
  destination: 'Urusan keluarga (koreksi)',
  reason: 'Kembali sebelum jam pelajaran dimulai',
})
if (corrected.data.revision !== 3) throw Error('correction revision mismatch')

const previewAfterEarlyReturn = await check('GET', PREVIEW, `${PREVIEW}?scheduleId=${SCHED_1}&date=${today}`, 200, teacher)
const recAfter = previewAfterEarlyReturn.data.records.find((r) => r.studentId === STUDENT_1)
if (!recAfter || recAfter.status !== null || recAfter.defaultSource !== null) {
  throw Error(`expected null default after early return before slot, got ${JSON.stringify(recAfter)}`)
}

// 6. Unified source filtering: source=LEGACY returns only guard's PUTRA legacy row (excludes PUTRI)
const legacyRes = await check('GET', PASSES, `${PASSES}?source=LEGACY`, 200, guard)
if (legacyRes.data.length !== 1 || legacyRes.data[0].legacyPermitId !== 'leg-sec-1' || legacyRes.data[0].source !== 'LEGACY') {
  throw Error(`unexpected unified LEGACY gate passes result: ${JSON.stringify(legacyRes.data)}`)
}
const opRes = await check('GET', PASSES, `${PASSES}?source=OPERATIONAL`, 200, guard)
if (opRes.data.some((r) => r.source !== 'OPERATIONAL')) {
  throw Error(`expected only OPERATIONAL gate passes, got: ${JSON.stringify(opRes.data)}`)
}

// 7. Active student lookup for security gate recording (scope-isolated, requires security.gate:record)
const LOOKUP = '/api/v1/security/students/lookup'
await check('GET', LOOKUP, `${LOOKUP}?search=Santri`, 401)
await check('GET', LOOKUP, `${LOOKUP}?search=Santri`, 403, teacher)
await check('GET', LOOKUP, `${LOOKUP}?search=`, 400, guard)
const secLookup = await check('GET', LOOKUP, `${LOOKUP}?search=Santri`, 200, guard)
if (!secLookup.data.some((s) => s.id === STUDENT_1) || secLookup.data.some((s) => s.groupScope !== 'PUTRA')) {
  throw Error(`unexpected security student lookup result: ${JSON.stringify(secLookup.data)}`)
}

console.log('V3 security gate departure/return/correction, student lookup, unified legacy mapping, and V1 attendance preview integration checks passed.')
