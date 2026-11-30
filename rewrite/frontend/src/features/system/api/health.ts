import { apiRequest, type ApiSuccessEnvelope } from '@/lib/api-client'
import type { components } from '@/lib/api.generated'

export type ReadinessData = components['schemas']['ReadinessResponse']['data']

export async function fetchReadiness(
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<ReadinessData>> {
  const envelope = await apiRequest<{ status?: unknown }>('/health/ready', {
    signal,
  })
  if (envelope.data?.status !== 'ready') {
    throw new Error('Unexpected readiness status')
  }
  return {
    data: { status: 'ready' },
    meta: envelope.meta,
  }
}
