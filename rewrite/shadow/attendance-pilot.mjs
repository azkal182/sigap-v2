/**
 * Synthetic/local attendance shadow pilot. This module does not discover a DB,
 * obtain credentials, publish events, log payloads or contact external systems.
 * The caller must provide an isolated target and a verified source snapshot.
 */
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const STATUSES=new Set(['PRESENT','SICK','PERMIT','ABSENT'])
function index(rows) {
 if(!Array.isArray(rows)||rows.length===0)return null
 const mapped=new Map()
 for(const row of rows){
  if(!row||!UUID.test(row.studentId)||!STATUSES.has(row.status)||mapped.has(row.studentId))return null
  mapped.set(row.studentId,row.status)
 }
 return mapped
}
export function compareEffects(source,target){
 const a=index(source),b=index(target)
 if(!a||!b)return {outcome:'UNCOMPARABLE'}
 const ids=new Set([...a.keys(),...b.keys()]);let mismatches=0
 for(const id of ids)if(a.get(id)!==b.get(id))mismatches++
 return {outcome:mismatches?'MISMATCH':'MATCH',compared:ids.size,mismatches}
}
/**
 * Source input is not evidence of effect: legacy createMany skips duplicates.
 * Replay is forbidden unless a trusted caller asserts complete committed effects,
 * a verified actor/ID mapping and matching snapshot. The supplied event ID is
 * the target idempotency key. Error messages and actual records are not returned.
 */
export async function replayVerifiedEvent(sourceEvent,{verify,submit,read}){
 // Only the trusted adapter can supply mapping, snapshot and actual-effect evidence.
 // Untrusted source payloads cannot self-assert that they are verified.
 if(typeof verify!=='function'||typeof submit!=='function'||typeof read!=='function')return {outcome:'UNCOMPARABLE'}
 let event
 try { event=await verify(sourceEvent) } catch { return {outcome:'RETRYABLE_UNKNOWN'} }
 if(!event||!UUID.test(event.eventId)||!UUID.test(event.scheduleId)||
    !/^\d{4}-\d{2}-\d{2}$/.test(event.date)||event.effectVerified!==true||
    event.actorMappingVerified!==true||event.snapshotMatched!==true||!index(event.actualEffects))
  return {outcome:'UNCOMPARABLE'}
 const payload={scheduleId:event.scheduleId,date:event.date,idempotencyKey:event.eventId,
  records:event.actualEffects.map(({studentId,status})=>({studentId,status}))}
 let result
 try { result=await submit(payload) } catch { return {outcome:'RETRYABLE_UNKNOWN'} }
 if(!result||!Number.isInteger(result.status))return {outcome:'RETRYABLE_UNKNOWN'}
 if(result.status>=500)return {outcome:'RETRYABLE_UNKNOWN'}
 if(![200,201].includes(result.status))return {outcome:'UNCOMPARABLE'}
 let actual
 try { actual=await read(event.scheduleId,event.date) } catch { return {outcome:'RETRYABLE_UNKNOWN'} }
 return compareEffects(event.actualEffects,actual)
}

/**
 * Maps a pilot replay outcome to sanitized V1s shadow_executions metadata.
 * Never treats a retryable/uncomparable outcome as MATCH, and never includes
 * raw payloads, student identities, credentials, or UKS complaints.
 */
export function toShadowExecutionMetadata(result) {
 if (!result || typeof result !== 'object') {
  return { status: 'FAILED', comparisonStatus: 'UNCOMPARED', errorCode: 'UNKNOWN_OUTCOME', comparedCount: 0, mismatchCount: 0 }
 }
 if (result.outcome === 'MATCH') {
  return { status: 'SUCCEEDED', comparisonStatus: 'MATCH', errorCode: null, comparedCount: result.compared ?? 0, mismatchCount: 0 }
 }
 if (result.outcome === 'MISMATCH') {
  return { status: 'SUCCEEDED', comparisonStatus: 'MISMATCH', errorCode: null, comparedCount: result.compared ?? 0, mismatchCount: result.mismatches ?? 0 }
 }
 if (result.outcome === 'RETRYABLE_UNKNOWN') {
  return { status: 'FAILED', comparisonStatus: 'UNCOMPARED', errorCode: 'RETRYABLE_DEPENDENCY_ERROR', comparedCount: 0, mismatchCount: 0 }
 }
 return { status: 'FAILED', comparisonStatus: 'UNCOMPARED', errorCode: 'UNCOMPARABLE_EVENT', comparedCount: 0, mismatchCount: 0 }
}
