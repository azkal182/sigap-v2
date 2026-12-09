import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import Ajv2020 from 'ajv/dist/2020.js'

const [base, month] = process.argv.slice(2)
if (!base || !month) {
  throw Error('usage: verify-v6a-runtime.mjs <base-url> <YYYY-MM>')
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

const checkJson = async (template, path, expected, session) => {
  const op = spec.paths[template].get
  const headers = session?.cookie ? { cookie: session.cookie } : {}
  const res = await fetch(`${base}${path}`, { headers })
  const text = await res.text()
  const json = text ? JSON.parse(text) : null
  if (res.status !== expected) {
    throw Error(`GET ${path} expected ${expected}, got ${res.status}: ${text}`)
  }
  const schema = op.responses[String(expected)]?.content?.['application/json']?.schema
  if (schema) validate(schema, json, `GET ${template} ${expected}`)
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
  return { cookie: res.headers.get('set-cookie')?.split(';')[0] }
}

const ATT = '/api/v1/reports/attendance'
const PROG = '/api/v1/reports/academic-progress'
const HOME = '/api/v1/reports/homeroom'
const PDF = '/api/v1/reports/student-monthly/{id}/pdf'
const ZIP = '/api/v1/reports/homeroom/{id}/zip'

const STUDENT_PUTRA = '00000000-0000-4000-8000-000000009001'
const STUDENT_PUTRI = '00000000-0000-4000-8000-000000009002'
const CLASS_PUTRA = '00000000-0000-4000-8000-000000000501'
const CLASS_PUTRI = '00000000-0000-4000-8000-000000000502'

const reporter = await login('petugas.laporan', 'ReportPass123!')
const homeroom = await login('wali.kelas', 'ReportPass123!')
const outsider = await login('outsider.user', 'OutsiderPass123!')

// 1. Unauthenticated & unauthorized rejections (fixes legacy unauthenticated PDF vulnerability!)
await checkJson(ATT, ATT, 401)
await checkJson(PROG, PROG, 401)
await checkJson(HOME, HOME, 401)
await checkJson(PDF, `/api/v1/reports/student-monthly/${STUDENT_PUTRA}/pdf?month=${month}`, 401)
await checkJson(ZIP, `/api/v1/reports/homeroom/${CLASS_PUTRA}/zip?month=${month}`, 401)
await checkJson(ATT, ATT, 403, outsider)
await checkJson(PROG, PROG, 403, outsider)
await checkJson(HOME, HOME, 403, outsider)

// 2. Attendance report (scoped to PUTRA only: 2 records -> 1 PRESENT, 1 SICK = 50%)
const attRes = await checkJson(ATT, `${ATT}?dateFrom=${month}-01&dateTo=${month}-28`, 200, reporter)
if (attRes.data.summary.totalRecords !== 2 || attRes.data.summary.present !== 1 || attRes.data.summary.sick !== 1 || attRes.data.summary.attendancePercent !== 50) {
  throw Error(`unexpected attendance report summary: ${JSON.stringify(attRes.data.summary)}`)
}
if (attRes.data.byDormitory.length !== 1 || attRes.data.byDormitory[0].groupScope !== 'PUTRA') {
  throw Error(`expected PUTRA-only scope in attendance report: ${JSON.stringify(attRes.data.byDormitory)}`)
}

// 3. Academic progress report (scoped to PUTRA: 1 student, 1/2 SKS passed = 50%, TELAT since >180 days)
const progRes = await checkJson(PROG, PROG, 200, reporter)
if (progRes.data.summary.totalStudents !== 1 || progRes.data.summary.telat !== 1 || progRes.data.summary.avgCompletionPercent !== 50) {
  throw Error(`unexpected academic progress report: ${JSON.stringify(progRes.data.summary)}`)
}

// 4. Homeroom report accessible directly by active homeroom teacher (WITHOUT dormitory.report:view!)
const homeRes = await checkJson(HOME, `${HOME}?month=${month}`, 200, homeroom)
if (homeRes.data.classes.length !== 1 || homeRes.data.selectedClassId !== CLASS_PUTRA || homeRes.data.students.length !== 1) {
  throw Error(`unexpected homeroom report for teacher: ${JSON.stringify(homeRes.data)}`)
}
// Homeroom teacher cannot access another class (PUTRI) -> 404
await checkJson(HOME, `${HOME}?classId=${CLASS_PUTRI}&month=${month}`, 404, homeroom)

// 5. Real PDF export (starts with %PDF-1.4) & cross-scope rejected 404
const pdfRes = await fetch(`${base}/api/v1/reports/student-monthly/${STUDENT_PUTRA}/pdf?month=${month}`, {
  headers: { cookie: homeroom.cookie },
})
if (pdfRes.status !== 200 || !pdfRes.headers.get('content-type')?.includes('application/pdf')) {
  throw Error(`unexpected PDF export response: ${pdfRes.status}`)
}
const pdfBuf = Buffer.from(await pdfRes.arrayBuffer())
if (!pdfBuf.subarray(0, 8).toString('ascii').startsWith('%PDF-1.4')) {
  throw Error('invalid PDF header')
}
await checkJson(PDF, `/api/v1/reports/student-monthly/${STUDENT_PUTRI}/pdf?month=${month}`, 404, homeroom)

// 6. Real ZIP export (starts with PK\x03\x04) & cross-scope rejected 404
const zipRes = await fetch(`${base}/api/v1/reports/homeroom/${CLASS_PUTRA}/zip?month=${month}`, {
  headers: { cookie: homeroom.cookie },
})
if (zipRes.status !== 200 || !zipRes.headers.get('content-type')?.includes('application/zip')) {
  throw Error(`unexpected ZIP export response: ${zipRes.status}`)
}
const zipBuf = Buffer.from(await zipRes.arrayBuffer())
if (zipBuf[0] !== 0x50 || zipBuf[1] !== 0x4b || zipBuf[2] !== 0x03 || zipBuf[3] !== 0x04) {
  throw Error('invalid ZIP header')
}
await checkJson(ZIP, `/api/v1/reports/homeroom/${CLASS_PUTRI}/zip?month=${month}`, 404, homeroom)

console.log('V6a attendance report, academic progress report, homeroom report, and authenticated PDF/ZIP exports passed.')
