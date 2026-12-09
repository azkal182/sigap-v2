import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import Ajv2020 from 'ajv/dist/2020.js'

const [base, today] = process.argv.slice(2)
if (!base || !today) {
  throw Error('usage: verify-v5-runtime.mjs <base-url> <YYYY-MM-DD>')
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

const REGS = '/api/v1/exam-registrations'
const CANCEL = '/api/v1/exam-registrations/{id}/cancel'
const RESULT = '/api/v1/exam-registrations/{id}/result'
const PROGRESS = '/api/v1/students/{id}/academic-progress'

const STUDENT_PUTRA = '00000000-0000-4000-8000-000000009001'
const STUDENT_PUTRI = '00000000-0000-4000-8000-000000009002'
const SKS_1 = '00000000-0000-4000-8000-000000004001' // KKM 75
const SKS_2 = '00000000-0000-4000-8000-000000004002' // KKM 70

const officer = await login('petugas.ujian', 'ExamPass123!')
const corrector = await login('korektor.ujian', 'ExamPass123!')
const outsider = await login('outsider.user', 'OutsiderPass123!')

// 1. Auth & permission enforcement
await check('GET', REGS, REGS, 401)
await check('GET', REGS, REGS, 403, outsider)
await check('GET', PROGRESS, `/api/v1/students/${STUDENT_PUTRA}/academic-progress`, 403, outsider)
await check('POST', REGS, REGS, 404, officer, { studentId: STUDENT_PUTRI, sksVersionId: SKS_1 })

// 2. Register student for SKS_1 on today (attempt 1 fails with 60 < 75)
const reg1 = await check('POST', REGS, REGS, 201, officer, {
  studentId: STUDENT_PUTRA,
  sksVersionId: SKS_1,
  scheduledAt: `${today}T09:00:00+07:00`,
})
// Duplicate registration same Jakarta day -> 409
await check('POST', REGS, REGS, 409, officer, {
  studentId: STUDENT_PUTRA,
  sksVersionId: SKS_1,
  scheduledAt: `${today}T14:00:00+07:00`,
})

const graded1 = await check('PUT', RESULT, `/api/v1/exam-registrations/${reg1.data.id}/result`, 200, officer, {
  score: 60,
  expectedRevision: 0,
})
if (graded1.data.status !== 'COMPLETED' || graded1.data.result.attemptNumber !== 1 || graded1.data.result.passed !== false || graded1.data.result.passingGradeSnapshot !== 75) {
  throw Error(`unexpected attempt 1 result: ${JSON.stringify(graded1.data)}`)
}

// Progress after failed attempt: 0 passed SKS!
const progFail = await check('GET', PROGRESS, `/api/v1/students/${STUDENT_PUTRA}/academic-progress`, 200, officer)
if (progFail.data.totalTrackSks !== 2 || progFail.data.passedTrackSks !== 0 || progFail.data.completionPercent !== 0) {
  throw Error(`failed exam must not count as passed SKS: ${JSON.stringify(progFail.data)}`)
}

// 3. Officer without academic.registration-test:correct is rejected 403 on score correction!
await check('PUT', RESULT, `/api/v1/exam-registrations/${reg1.data.id}/result`, 403, officer, {
  score: 85,
  expectedRevision: 0,
  reason: 'Tidak punya izin koreksi',
})
// Corrector with academic.registration-test:correct: without reason -> 400; stale revision -> 409; valid -> passed=true
await check('PUT', RESULT, `/api/v1/exam-registrations/${reg1.data.id}/result`, 400, corrector, {
  score: 85,
  expectedRevision: 0,
})
await check('PUT', RESULT, `/api/v1/exam-registrations/${reg1.data.id}/result`, 409, corrector, {
  score: 85,
  expectedRevision: 99,
  reason: 'Revisi usang',
})
const corrected1 = await check('PUT', RESULT, `/api/v1/exam-registrations/${reg1.data.id}/result`, 200, corrector, {
  score: 85,
  expectedRevision: 0,
  reason: 'Salah input angka lembar jawaban',
})
if (corrected1.data.result.passed !== true || corrected1.data.result.revision !== 1) {
  throw Error(`expected corrected result passed=true rev=1: ${JSON.stringify(corrected1.data)}`)
}

// Progress after correction: 1 of 2 passed (50%)
const progPass1 = await check('GET', PROGRESS, `/api/v1/students/${STUDENT_PUTRA}/academic-progress`, 200, officer)
if (progPass1.data.passedTrackSks !== 1 || progPass1.data.completionPercent !== 50) {
  throw Error(`expected 1/2 passed (50%), got: ${JSON.stringify(progPass1.data)}`)
}

// 4. Register SKS_2 and cancel PENDING -> CANCELLED (and reject grading cancelled with 409)
const reg2 = await check('POST', REGS, REGS, 201, officer, {
  studentId: STUDENT_PUTRA,
  sksVersionId: SKS_2,
  scheduledAt: `${today}T10:00:00+07:00`,
})
const cancelled = await check('POST', CANCEL, `/api/v1/exam-registrations/${reg2.data.id}/cancel`, 200, officer, {
  expectedRevision: 0,
})
if (cancelled.data.status !== 'CANCELLED') {
  throw Error(`expected CANCELLED, got ${cancelled.data.status}`)
}
await check('PUT', RESULT, `/api/v1/exam-registrations/${reg2.data.id}/result`, 409, officer, {
  score: 80,
  expectedRevision: 1,
})

// 5. Cross-scope student progress rejected with 404
await check('GET', PROGRESS, `/api/v1/students/${STUDENT_PUTRI}/academic-progress`, 404, officer)

// 6. Active student & SKS version lookup for exam registration picker
const LOOKUP_STUDENTS = '/api/v1/exam-registrations/students/lookup'
const LOOKUP_SKS = '/api/v1/exam-registrations/sks-versions/lookup'
await check('GET', LOOKUP_STUDENTS, `${LOOKUP_STUDENTS}?search=Santri`, 401)
await check('GET', LOOKUP_STUDENTS, `${LOOKUP_STUDENTS}?search=`, 400, officer)
const studLookup = await check('GET', LOOKUP_STUDENTS, `${LOOKUP_STUDENTS}?search=Santri`, 200, officer)
if (!studLookup.data.some((s) => s.id === STUDENT_PUTRA) || studLookup.data.some((s) => s.groupScope !== 'PUTRA')) {
  throw Error(`unexpected exam student lookup: ${JSON.stringify(studLookup.data)}`)
}
await check('GET', LOOKUP_SKS, LOOKUP_SKS, 400, officer)
const sksLookup = await check('GET', LOOKUP_SKS, `${LOOKUP_SKS}?search=SKS`, 200, officer)
if (!sksLookup.data.some((k) => k.id === SKS_1)) {
  throw Error(`unexpected exam SKS lookup: ${JSON.stringify(sksLookup.data)}`)
}

console.log('V5 exam registration, student/SKS lookup, attempt numbering, grading/correction, cancellation, and SKS progress checks passed.')
