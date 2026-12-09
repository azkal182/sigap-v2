import { apiRequest } from '@/lib/api-client'
import type { components } from '@/lib/api.generated'

export type SurveyPeriod = components['schemas']['SurveyPeriod']
export type CreateSurveyPeriodInput =
  components['schemas']['CreateSurveyPeriodInput']
export type SurveyPeriodStats = components['schemas']['SurveyPeriodStats']
export type PublicActiveSurvey = components['schemas']['PublicActiveSurvey']
export type PublicSurveyStudentLookup =
  components['schemas']['PublicSurveyStudentLookup']
export type PublicSurveySubmitResult =
  components['schemas']['PublicSurveySubmitResult']

export interface SurveyFieldDef {
  key: string
  label: string
  type: 'rating_5' | 'nps_11' | 'text_long' | 'file'
  required?: boolean
  comment?: {
    enabled?: boolean
    key?: string
    label?: string
    required?: boolean
    showWhenRatingLTE?: number
  }
}

export interface SurveyTemplateShape {
  version: number
  title: string
  fields: SurveyFieldDef[]
}

export function parseTemplate(raw: Record<string, unknown>): SurveyTemplateShape {
  const fields = Array.isArray(raw.fields)
    ? (raw.fields as SurveyFieldDef[])
    : []
  return {
    version: typeof raw.version === 'number' ? raw.version : 1,
    title: typeof raw.title === 'string' ? raw.title : 'Survei',
    fields,
  }
}

export async function listSurveyPeriods(signal?: AbortSignal) {
  const env = await apiRequest<SurveyPeriod[]>('/api/v1/admin/surveys/periods', {
    signal,
  })
  return env.data
}

export interface CreateSurveyPeriodPayload {
  name: string
  startsAt: string | null
  endsAt: string | null
  template: Record<string, unknown>
}

export async function createSurveyPeriod(input: CreateSurveyPeriodPayload) {
  const env = await apiRequest<SurveyPeriod>('/api/v1/admin/surveys/periods', {
    method: 'POST',
    body: input,
  })
  return env.data
}

export async function activateSurveyPeriod(id: string) {
  const env = await apiRequest<SurveyPeriod>(
    `/api/v1/admin/surveys/periods/${encodeURIComponent(id)}/activate`,
    { method: 'POST' },
  )
  return env.data
}

export async function getSurveyPeriodStats(id: string, signal?: AbortSignal) {
  const env = await apiRequest<SurveyPeriodStats>(
    `/api/v1/admin/surveys/periods/${encodeURIComponent(id)}/stats`,
    { signal },
  )
  return env.data
}

export function surveyCommentsCsvUrl(id: string) {
  return `/api/v1/admin/surveys/periods/${encodeURIComponent(id)}/comments.csv`
}

export async function getPublicActiveSurvey(signal?: AbortSignal) {
  const env = await apiRequest<PublicActiveSurvey | null>(
    '/api/v1/public/surveys/active',
    { signal },
  )
  return env.data
}

export async function lookupPublicSurveyStudent(nis: string) {
  const params = new URLSearchParams({ nis: nis.trim() })
  const env = await apiRequest<PublicSurveyStudentLookup>(
    `/api/v1/public/surveys/students/lookup?${params.toString()}`,
  )
  return env.data
}

export async function submitPublicSurveyResponse(
  periodId: string,
  nis: string,
  answers: Record<string, unknown>,
) {
  const env = await apiRequest<PublicSurveySubmitResult>(
    `/api/v1/public/surveys/${encodeURIComponent(periodId)}/responses`,
    {
      method: 'POST',
      body: { nis: nis.trim(), answers },
    },
  )
  return env.data
}
