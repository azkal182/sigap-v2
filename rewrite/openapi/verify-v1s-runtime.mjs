import { readFile } from 'node:fs/promises'
import Ajv from 'ajv/dist/2020.js'
import { parse } from 'yaml'
import { execFileSync } from 'node:child_process'
import { compareEffects, toShadowExecutionMetadata } from '../shadow/attendance-pilot.mjs'

const base = process.argv[2]
const container = process.argv[3]
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error('Loopback only')

function sql(statement) {
  execFileSync(
    'docker',
    ['exec', '-i', container, 'psql', '-U', 'sigap_test', '-d', 'sigap_test', '-v', 'ON_ERROR_STOP=1', '-q'],
    { input: statement, stdio: ['pipe', 'ignore', 'pipe'] },
  )
}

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

async function check(method, template, path, expected, auth, extraHeaders = {}) {
  const headers = { ...extraHeaders }
  if (auth?.cookie) headers.cookie = auth.cookie
  const response = await fetch(base + path, { method, headers })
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

const SUMMARY = '/api/v1/admin/shadow/summary'
const EVENTS = '/api/v1/admin/shadow/events'
const DETAIL = '/api/v1/admin/shadow/events/{id}'
const RETRY = '/api/v1/admin/shadow/events/{id}/retry'

const EVT_MATCH = '00000000-0000-4000-8000-000000008101'
const EVT_MISMATCH = '00000000-0000-4000-8000-000000008102'
const EVT_FAILED = '00000000-0000-4000-8000-000000008103'
const EVT_PENDING = '00000000-0000-4000-8000-000000008104'
const EVT_INTENTIONAL = '00000000-0000-4000-8000-000000008105'
const EVT_UNKNOWN = '00000000-0000-4000-8000-000000008999'

// 1. Unauthenticated rejected
await check('GET', SUMMARY, SUMMARY, 401)
await check('GET', EVENTS, EVENTS, 401)
await check('GET', DETAIL, `${EVENTS}/${EVT_MATCH}`, 401)
await check('POST', RETRY, `${EVENTS}/${EVT_FAILED}/retry`, 401)

const allowed = await login('allowed')
const partial = await login('partial')
const denied = await login('denied')

// 2. Partial scope & missing permission rejected
await check('GET', SUMMARY, SUMMARY, 403, partial)
await check('GET', SUMMARY, SUMMARY, 403, denied)
await check('GET', EVENTS, EVENTS, 403, partial)
await check('GET', DETAIL, `${EVENTS}/${EVT_MATCH}`, 403, denied)
await check('POST', RETRY, `${EVENTS}/${EVT_FAILED}/retry`, 403, partial, {
  origin: 'http://127.0.0.1:5173',
  'x-csrf-token': partial.csrf,
})

// 3. Summary reflects totals, comparisons, lag, and honest domain coverage
const summary = await check('GET', SUMMARY, SUMMARY, 200, allowed)
if (summary.data.totals.total !== 5) throw Error(`unexpected total: ${summary.data.totals.total}`)
if (summary.data.totals.succeeded !== 3) throw Error('expected 3 succeeded')
if (summary.data.totals.failed !== 1) throw Error('expected 1 failed')
if (summary.data.totals.pending !== 1) throw Error('expected 1 pending')
if (summary.data.comparisons.matched !== 1) throw Error('expected 1 matched')
if (summary.data.comparisons.mismatched !== 1) throw Error('expected 1 mismatched')
if (summary.data.comparisons.intentionalDiff !== 1) throw Error('expected 1 intentionalDiff')
if (summary.data.comparisons.uncompared !== 2) throw Error('expected 2 uncompared')
if (summary.data.oldestPendingAgeSeconds === null || summary.data.oldestPendingAgeSeconds < 60) {
  throw Error('expected oldestPendingAgeSeconds >= 60')
}
const attendanceDomain = summary.data.domains.find((d) => d.domain === 'attendance')
const uksDomain = summary.data.domains.find((d) => d.domain === 'uks')
if (!attendanceDomain || attendanceDomain.coverageState !== 'PARTIAL') throw Error('attendance coverage mismatch')
if (!uksDomain || uksDomain.coverageState !== 'NOT_CAPTURED') throw Error('uks must be NOT_CAPTURED')

// 4. List filtering, pagination, and query validation
const mismatchList = await check('GET', EVENTS, `${EVENTS}?domain=attendance&status=SUCCEEDED&comparisonStatus=MISMATCH`, 200, allowed)
if (mismatchList.data.length !== 1 || mismatchList.data[0].id !== EVT_MISMATCH) throw Error('mismatch filter failed')
if (mismatchList.data[0].mismatchCount !== 2) throw Error('expected mismatchCount=2')
await check('GET', EVENTS, `${EVENTS}?from=not-a-date`, 400, allowed)
await check('GET', EVENTS, `${EVENTS}?status=BOGUS`, 400, allowed)

// 5. Event detail lookup & 404
const detail = await check('GET', DETAIL, `${EVENTS}/${EVT_FAILED}`, 200, allowed)
if (detail.data.errorCode !== 'DEPENDENCY_TIMEOUT') throw Error('unexpected errorCode')
await check('GET', DETAIL, `${EVENTS}/${EVT_UNKNOWN}`, 404, allowed)
await check('GET', DETAIL, `${EVENTS}/not-a-uuid`, 400, allowed)

// 6. Retry flow: CSRF required, FAILED -> PENDING, non-FAILED -> 409
await check('POST', RETRY, `${EVENTS}/${EVT_FAILED}/retry`, 401, allowed)
const retried = await check('POST', RETRY, `${EVENTS}/${EVT_FAILED}/retry`, 200, allowed, {
  origin: 'http://127.0.0.1:5173',
  'x-csrf-token': allowed.csrf,
})
if (retried.data.status !== 'PENDING' || retried.data.errorCode !== null) throw Error('retry state transition failed')
// Retrying again (now PENDING) or retrying SUCCEEDED must return 409
await check('POST', RETRY, `${EVENTS}/${EVT_FAILED}/retry`, 409, allowed, {
  origin: 'http://127.0.0.1:5173',
  'x-csrf-token': allowed.csrf,
})
await check('POST', RETRY, `${EVENTS}/${EVT_MATCH}/retry`, 409, allowed, {
  origin: 'http://127.0.0.1:5173',
  'x-csrf-token': allowed.csrf,
})
await check('POST', RETRY, `${EVENTS}/${EVT_UNKNOWN}/retry`, 404, allowed, {
  origin: 'http://127.0.0.1:5173',
  'x-csrf-token': allowed.csrf,
})

// 7. End-to-end pilot helper -> shadow_executions -> monitored via API
const pilotEventId = '00000000-0000-4000-8000-000000008199'
const studentA = '00000000-0000-4000-8000-000000009001'
const pilotMeta = toShadowExecutionMetadata(
  compareEffects([{ studentId: studentA, status: 'PRESENT' }], [{ studentId: studentA, status: 'SICK' }]),
)
sql(`INSERT INTO shadow_executions(id,domain,event_type,source_snapshot_id,source_version,status,comparison_status,attempts,occurred_at,processed_at,compared_count,mismatch_count,worker_id)
 VALUES('${pilotEventId}','attendance','attendance.submit','snap-pilot-e2e','legacy-v1','${pilotMeta.status}','${pilotMeta.comparisonStatus}',1,clock_timestamp(),clock_timestamp(),${pilotMeta.comparedCount},${pilotMeta.mismatchCount},'pilot-worker-1')
 ON CONFLICT (id) DO NOTHING;`)
const pilotDetail = await check('GET', DETAIL, `${EVENTS}/${pilotEventId}`, 200, allowed)
if (pilotDetail.data.status !== 'SUCCEEDED' || pilotDetail.data.comparisonStatus !== 'MISMATCH' || pilotDetail.data.mismatchCount !== 1) {
  throw Error('pilot e2e event mismatch')
}

// 8. Fail closed when audit table fails
sql("CREATE FUNCTION fail_shadow_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit failure'; END $$; CREATE TRIGGER shadow_audit_fail BEFORE INSERT ON shadow_monitoring_audit_events FOR EACH ROW EXECUTE FUNCTION fail_shadow_audit();")
await check('GET', SUMMARY, SUMMARY, 503, allowed)
sql('DROP TRIGGER shadow_audit_fail ON shadow_monitoring_audit_events; DROP FUNCTION fail_shadow_audit();')

// 9. Scope revocation immediately blocks access
sql("DELETE FROM access_user_dormitories WHERE user_id='00000000-0000-4000-8000-000000000001' AND dormitory_id='00000000-0000-4000-8000-000000000302'")
await check('GET', SUMMARY, SUMMARY, 403, allowed)

console.log('V1s shadow monitoring OpenAPI, authorization, retry, audit, and pilot e2e checks passed.')
