import { apiRequest } from '@/lib/api-client'
import type { components } from '@/lib/api.generated'

export type IntegrationClient = components['schemas']['IntegrationClient']
export type CreateIntegrationClientRequest =
  components['schemas']['CreateIntegrationClientRequest']
export type IntegrationRecipient = components['schemas']['IntegrationRecipient']
export type CreateIntegrationRecipientRequest =
  components['schemas']['CreateIntegrationRecipientRequest']
export type IntegrationDeliveryLog =
  components['schemas']['IntegrationDeliveryLog']
export type DispatchIntegrationReportRequest =
  components['schemas']['DispatchIntegrationReportRequest']

export async function fetchIntegrationClients(signal?: AbortSignal) {
  const env = await apiRequest<IntegrationClient[]>(
    '/api/v1/admin/integrations/clients',
    { signal },
  )
  return env.data
}

export async function createIntegrationClient(
  payload: CreateIntegrationClientRequest,
) {
  const env = await apiRequest<{ client: IntegrationClient; token: string }>(
    '/api/v1/admin/integrations/clients',
    { method: 'POST', body: payload },
  )
  return env.data
}

export async function revokeIntegrationClient(id: string) {
  const env = await apiRequest<IntegrationClient>(
    `/api/v1/admin/integrations/clients/${encodeURIComponent(id)}/revoke`,
    { method: 'POST' },
  )
  return env.data
}

export async function fetchIntegrationRecipients(signal?: AbortSignal) {
  const env = await apiRequest<IntegrationRecipient[]>(
    '/api/v1/admin/integrations/recipients',
    { signal },
  )
  return env.data
}

export async function createIntegrationRecipient(
  payload: CreateIntegrationRecipientRequest,
) {
  const env = await apiRequest<IntegrationRecipient>(
    '/api/v1/admin/integrations/recipients',
    { method: 'POST', body: payload },
  )
  return env.data
}

export async function toggleIntegrationRecipient(id: string, active: boolean) {
  const env = await apiRequest<IntegrationRecipient>(
    `/api/v1/admin/integrations/recipients/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: { active } },
  )
  return env.data
}

export async function fetchIntegrationDeliveries(signal?: AbortSignal) {
  const env = await apiRequest<IntegrationDeliveryLog[]>(
    '/api/v1/admin/integrations/deliveries',
    { signal },
  )
  return env.data
}

export async function dispatchIntegrationReport(
  payload: DispatchIntegrationReportRequest,
) {
  const env = await apiRequest<{
    mode: 'DRY_RUN' | 'LIVE'
    reportType: 'DAILY_ATTENDANCE' | 'MONTHLY_ACADEMIC'
    dispatchedCount: number
  }>('/api/v1/admin/integrations/deliveries/dispatch', {
    method: 'POST',
    body: payload,
  })
  return env.data
}
