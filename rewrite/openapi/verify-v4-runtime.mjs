import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import Ajv2020 from 'ajv/dist/2020.js'

const [base, today] = process.argv.slice(2)
if (!base || !today) {
  throw Error('usage: verify-v4-runtime.mjs <base-url> <YYYY-MM-DD>')
}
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

const check = async (method, template, path, expected, session, body) => {
  const op = spec.paths[template][method.toLowerCase()]
  const headers = {}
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
  const respSpec = op.responses[String(expected)]
  const schema = respSpec?.content?.['application/json']?.schema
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
  const cookie = res.headers.get('set-cookie')?.split(';')[0]
  return { cookie, csrf: json.data.csrfToken }
}

const VISITS = '/api/v1/health/visits'
const RETURN = '/api/v1/health/visits/{id}/return'
const CORRECT = '/api/v1/health/visits/{id}'
const PREVIEW = '/api/v1/attendance/preview'

const STUDENT_PUTRA = '00000000-0000-4000-8000-000000009001'
const STUDENT_PUTRI = '00000000-0000-4000-8000-000000009002'
const SCHEDULE_ID = '00000000-0000-4000-8000-000000003001'
const SECRET_COMPLAINT = 'Keluhan sensitif UKS tidak boleh bocor ke pengajar'

const medic = await login('petugas.uks', 'UksPass123!')
const teacher = await login('ustadz.putra', 'TeacherPass123!')
const outsider = await login('outsider.user', 'OutsiderPass123!')

// 1. Auth & permission enforcement (teacher cannot read UKS visits / complaints)
await check('GET', VISITS, VISITS, 401)
await check('GET', VISITS, VISITS, 403, teacher)
await check('GET', VISITS, VISITS, 403, outsider)
await check('POST', VISITS, VISITS, 403, outsider, {
  studentId: STUDENT_PUTRA,
  complaint: 'Demam',
})

// 2. Cross-scope student rejected with 404
await check('POST', VISITS, VISITS, 404, medic, {
  studentId: STUDENT_PUTRI,
  complaint: 'Pusing',
})

// 3. Create active inpatient UKS visit for PUTRA student (overnight/today 06:30 WIB)
const created = await check('POST', VISITS, VISITS, 201, medic, {
  studentId: STUDENT_PUTRA,
  arrivedAt: `${today}T06:30:00+07:00`,
  isInpatient: true,
  complaint: SECRET_COMPLAINT,
  careNote: 'Observasi ruang UKS',
})
const visitId = created.data.id
if (!created.data.isInpatient || created.data.source !== 'OPERATIONAL') {
  throw Error(`unexpected created health visit: ${JSON.stringify(created.data)}`)
}

// Duplicate active visit rejected with 409
await check('POST', VISITS, VISITS, 409, medic, {
  studentId: STUDENT_PUTRA,
  complaint: 'Duplikat aktif',
})

// List filtered by state=INPATIENT
const inpatientList = await check('GET', VISITS, `${VISITS}?state=INPATIENT`, 200, medic)
if (!inpatientList.data.some((v) => v.id === visitId)) {
  throw Error('expected active inpatient visit in state=INPATIENT list')
}

// 4. V1 Attendance preview picks up HEALTH_VISIT -> SICK and NEVER leaks complaint text!
const prevActive = await check(
  'GET',
  PREVIEW,
  `${PREVIEW}?scheduleId=${SCHEDULE_ID}&date=${today}`,
  200,
  teacher,
)
const previewText = JSON.stringify(prevActive)
if (previewText.includes(SECRET_COMPLAINT) || previewText.includes('complaint')) {
  throw Error(`CRITICAL: UKS complaint leaked into attendance preview: ${previewText}`)
}
const recActive = prevActive.data.records.find((r) => r.studentId === STUDENT_PUTRA)
if (!recActive || recActive.status !== 'SICK' || recActive.defaultSource !== 'HEALTH_VISIT' || recActive.permitConflict) {
  throw Error(`expected HEALTH_VISIT -> SICK default in preview, got: ${JSON.stringify(recActive)}`)
}

// 5. Record return to dorm room (08:30 WIB -> still overlaps 07:00-08:00 slot)
const returned = await check('POST', RETURN, `/api/v1/health/visits/${visitId}/return`, 200, medic, {
  expectedRevision: 0,
  returnedAt: `${today}T08:30:00+07:00`,
})
if (!returned.data.returnedAt || returned.data.revision !== 1) {
  throw Error(`unexpected return result: ${JSON.stringify(returned.data)}`)
}
// Stale revision or already returned -> 409
await check('POST', RETURN, `/api/v1/health/visits/${visitId}/return`, 409, medic, {
  expectedRevision: 1,
})

// 6. Correct visit so student returned at exact slot boundary 07:00 WIB (07:00-08:00 slot -> strict boundary, no overlap!)
await check('PATCH', CORRECT, `/api/v1/health/visits/${visitId}`, 409, medic, {
  expectedRevision: 0,
  arrivedAt: `${today}T06:30:00+07:00`,
  returnedAt: `${today}T07:00:00+07:00`,
  isInpatient: false,
  complaint: SECRET_COMPLAINT,
  reason: 'Revisi usang',
})
const corrected = await check('PATCH', CORRECT, `/api/v1/health/visits/${visitId}`, 200, medic, {
  expectedRevision: 1,
  arrivedAt: `${today}T06:30:00+07:00`,
  returnedAt: `${today}T07:00:00+07:00`,
  isInpatient: false,
  complaint: SECRET_COMPLAINT,
  careNote: 'Sudah pulih',
  reason: 'Koreksi jam kembali tepat pukul 07:00 WIB',
})
if (corrected.data.revision !== 2 || corrected.data.isInpatient !== false) {
  throw Error(`unexpected correction result: ${JSON.stringify(corrected.data)}`)
}

const prevAfterBoundary = await check(
  'GET',
  PREVIEW,
  `${PREVIEW}?scheduleId=${SCHEDULE_ID}&date=${today}`,
  200,
  teacher,
)
const recBoundary = prevAfterBoundary.data.records.find((r) => r.studentId === STUDENT_PUTRA)
if (!recBoundary || recBoundary.status !== null || recBoundary.defaultSource !== null) {
  throw Error(`expected no overlap at exact 07:00 boundary, got: ${JSON.stringify(recBoundary)}`)
}

// 7. Unified source filtering: source=LEGACY returns only medic's PUTRA legacy row (excludes PUTRI)
const legacyRes = await check('GET', VISITS, `${VISITS}?source=LEGACY`, 200, medic)
if (legacyRes.data.length !== 1 || legacyRes.data[0].legacyPermitId !== 'leg-uks-1' || legacyRes.data[0].source !== 'LEGACY') {
  throw Error(`unexpected unified LEGACY health visits result: ${JSON.stringify(legacyRes.data)}`)
}
const opRes = await check('GET', VISITS, `${VISITS}?source=OPERATIONAL`, 200, medic)
if (opRes.data.some((r) => r.source !== 'OPERATIONAL')) {
  throw Error(`expected only OPERATIONAL health visits, got: ${JSON.stringify(opRes.data)}`)
}

// 8. Active student lookup for UKS recording (scope-isolated, requires health.visit:record)
const LOOKUP = '/api/v1/health/students/lookup'
await check('GET', LOOKUP, `${LOOKUP}?search=Santri`, 401)
await check('GET', LOOKUP, `${LOOKUP}?search=Santri`, 403, teacher)
await check('GET', LOOKUP, `${LOOKUP}?search=`, 400, medic)
const healthLookup = await check('GET', LOOKUP, `${LOOKUP}?search=Santri`, 200, medic)
if (!healthLookup.data.some((s) => s.id === STUDENT_PUTRA) || healthLookup.data.some((s) => s.groupScope !== 'PUTRA')) {
  throw Error(`unexpected health student lookup result: ${JSON.stringify(healthLookup.data)}`)
}

console.log('V4 UKS health visits, student lookup, inpatient/boundary/correction, unified legacy mapping, and V1 attendance preview privacy checks passed.')
