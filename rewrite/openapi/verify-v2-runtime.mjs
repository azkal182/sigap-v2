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
  if (response.status !== 200) throw Error(`login failed for ${username}: ${response.status}`)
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

const PREVIEW = '/api/v1/attendance/preview'
const SUBMIT = '/api/v1/attendance'
const LIST = '/api/v1/attendance/teachers'
const CORRECT = '/api/v1/attendance/teachers/{id}'

const SCHED_SUB = '00000000-0000-4000-8000-000000003001'
const SCHED_OVERRIDE = '00000000-0000-4000-8000-000000003002'
const STUDENT_1 = '00000000-0000-4000-8000-000000009001'
const TEACHER_PRIMARY = '00000000-0000-4000-8000-000000001001'
const TEACHER_SUB = '00000000-0000-4000-8000-000000001002'
const LEGACY_TA_ID = '00000000-0000-4000-8000-000000007701'

await check('GET', LIST, LIST, 401)

const primary = await login('primary_t')
const sub = await login('sub_t')
const staff = await login('staff_override')
const outsider = await login('outsider')

// Outsider with no permissions gets 403
await check('GET', LIST, LIST, 403, outsider)

// 1. Substitute opens preview & submits first -> sub PRESENT, primary ABSENT; primary second submit gets 409
await check('GET', PREVIEW, `${PREVIEW}?scheduleId=${SCHED_SUB}&date=${today}`, 200, sub)
await check('POST', SUBMIT, SUBMIT, 201, sub, {
  scheduleId: SCHED_SUB,
  date: today,
  idempotencyKey: '00000000-0000-4000-8000-00000000a001',
  records: [{ studentId: STUDENT_1, status: 'PRESENT', note: null }],
})
await check('POST', SUBMIT, SUBMIT, 409, primary, {
  scheduleId: SCHED_SUB,
  date: today,
  idempotencyKey: '00000000-0000-4000-8000-00000000a002',
  records: [{ studentId: STUDENT_1, status: 'PRESENT', note: null }],
})

// 2. Emergency override by authorized staff (no teacher profile!) -> opens preview & submits -> primary ABSENT, filledByMode = AUTHORIZED_OVERRIDE
await check('GET', PREVIEW, `${PREVIEW}?scheduleId=${SCHED_OVERRIDE}&date=${today}`, 200, staff)
await check('POST', SUBMIT, SUBMIT, 201, staff, {
  scheduleId: SCHED_OVERRIDE,
  date: today,
  idempotencyKey: '00000000-0000-4000-8000-00000000a003',
  records: [{ studentId: STUDENT_1, status: 'SICK', note: 'Darurat petugas' }],
})

// 3. Teacher self-view: primary sees ONLY their own records (not substitute's row)
const primaryRows = await check('GET', LIST, LIST, 200, primary)
if (primaryRows.data.some((r) => r.teacherId !== TEACHER_PRIMARY)) {
  throw Error('primary teacher saw another teacher record')
}
// Primary requesting substitute's teacherId gets empty list
const crossTeacher = await check('GET', LIST, `${LIST}?teacherId=${TEACHER_SUB}`, 200, primary)
if (crossTeacher.data.length !== 0) throw Error('teacher self-view leaked cross-teacher rows')

// 4. Staff/admin sees all records in scope (CURRENT + LEGACY)
const allRows = await check('GET', LIST, LIST, 200, staff)
const subRow = allRows.data.find((r) => r.source === 'CURRENT' && r.teacherId === TEACHER_SUB)
const overridePrimaryRow = allRows.data.find((r) => r.source === 'CURRENT' && r.filledByMode === 'AUTHORIZED_OVERRIDE')
const legacyRow = allRows.data.find((r) => r.id === LEGACY_TA_ID)
if (!subRow || subRow.status !== 'PRESENT' || subRow.roleInSession !== 'SUBSTITUTE') {
  throw Error('substitute teacher status mismatch')
}
if (!overridePrimaryRow || overridePrimaryRow.status !== 'ABSENT' || overridePrimaryRow.roleInSession !== 'PRIMARY') {
  throw Error('override primary teacher status mismatch')
}
if (!legacyRow || legacyRow.source !== 'LEGACY' || legacyRow.legacyAbsentDisclaimer !== true) {
  throw Error('legacy teacher attendance row mismatch')
}

// 5. Correction: teacher without attendance:correct gets 403; staff corrects CURRENT and LEGACY with expectedRevision & 409 stale check
await check('PATCH', CORRECT, `${LIST}/${overridePrimaryRow.id}`, 403, primary, {
  expectedRevision: 0,
  status: 'PERMIT',
  reason: 'Unauthorized attempt',
})
await check('PATCH', CORRECT, `${LIST}/${overridePrimaryRow.id}`, 200, staff, {
  expectedRevision: 0,
  status: 'SICK',
  reason: 'Pengajar utama melaporkan sakit',
})
// Stale expectedRevision=0 must fail with 409
await check('PATCH', CORRECT, `${LIST}/${overridePrimaryRow.id}`, 409, staff, {
  expectedRevision: 0,
  status: 'PRESENT',
  reason: 'Stale revision check',
})
// Correct LEGACY teacher attendance row while preserving sourceStatus='ABSENT'
await check('PATCH', CORRECT, `${LIST}/${LEGACY_TA_ID}`, 200, staff, {
  expectedRevision: 0,
  status: 'PRESENT',
  reason: 'Verifikasi manual arsip legacy',
})
const legacyAfter = await check('GET', LIST, `${LIST}?source=LEGACY`, 200, staff)
const updatedLegacy = legacyAfter.data.find((r) => r.id === LEGACY_TA_ID)
if (!updatedLegacy || updatedLegacy.status !== 'PRESENT' || updatedLegacy.sourceStatus !== 'ABSENT' || updatedLegacy.revision !== 1) {
  throw Error('legacy teacher attendance correction failed to preserve sourceStatus or bump revision')
}

console.log('V2 teacher attendance, substitute, emergency override, legacy archive, and correction runtime checks passed.')
