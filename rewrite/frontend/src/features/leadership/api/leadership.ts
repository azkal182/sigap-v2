import { apiRequest } from '@/lib/api-client'
import type { components } from '@/lib/api.generated'

export type LeadershipGroup = components['schemas']['LeadershipGroup']
export type LeadershipTerm = components['schemas']['LeadershipTerm']
export type LeadershipAssignment = components['schemas']['LeadershipAssignment']
export type StudentLeadershipHistoryItem =
  components['schemas']['StudentLeadershipHistoryItem']
export type LeadershipRole = 'CHAIRMAN' | 'MEMBER'

export async function listLeadershipGroups(signal?: AbortSignal) {
  const env = await apiRequest<LeadershipGroup[]>('/api/v1/leadership/groups', {
    signal,
  })
  return env.data
}

export async function createLeadershipGroup(
  input: components['schemas']['LeadershipGroupInput'],
) {
  const env = await apiRequest<LeadershipGroup>('/api/v1/leadership/groups', {
    method: 'POST',
    body: input,
  })
  return env.data
}

export async function updateLeadershipGroup(
  id: string,
  input: components['schemas']['LeadershipGroupInput'],
) {
  const env = await apiRequest<LeadershipGroup>(
    `/api/v1/leadership/groups/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: input,
    },
  )
  return env.data
}

export async function listLeadershipTerms(signal?: AbortSignal) {
  const env = await apiRequest<LeadershipTerm[]>('/api/v1/leadership/terms', {
    signal,
  })
  return env.data
}

export async function createLeadershipTerm(
  input: components['schemas']['LeadershipTermInput'],
) {
  const env = await apiRequest<LeadershipTerm>('/api/v1/leadership/terms', {
    method: 'POST',
    body: input,
  })
  return env.data
}

export async function updateLeadershipTerm(
  id: string,
  input: components['schemas']['LeadershipTermInput'],
) {
  const env = await apiRequest<LeadershipTerm>(
    `/api/v1/leadership/terms/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: input,
    },
  )
  return env.data
}

export interface AssignmentFilter {
  termId?: string
  groupId?: string
  role?: LeadershipRole
  search?: string
  page?: number
  limit?: number
}

export async function listLeadershipAssignments(
  filter: AssignmentFilter,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams()
  if (filter.termId) params.set('termId', filter.termId)
  if (filter.groupId) params.set('groupId', filter.groupId)
  if (filter.role) params.set('role', filter.role)
  if (filter.search?.trim()) params.set('search', filter.search.trim())
  if (filter.page) params.set('page', String(filter.page))
  if (filter.limit) params.set('limit', String(filter.limit))
  const qs = params.toString()
  const env = await apiRequest<LeadershipAssignment[]>(
    `/api/v1/leadership/assignments${qs ? `?${qs}` : ''}`,
    { signal },
  )
  return env.data
}

export async function createLeadershipAssignment(
  input: components['schemas']['CreateLeadershipAssignmentInput'],
) {
  const env = await apiRequest<LeadershipAssignment>(
    '/api/v1/leadership/assignments',
    {
      method: 'POST',
      body: input,
    },
  )
  return env.data
}

export async function deleteLeadershipAssignment(id: string) {
  const env = await apiRequest<{ id: string; deleted: boolean }>(
    `/api/v1/leadership/assignments/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  )
  return env.data
}

export async function getStudentLeadershipHistory(
  studentId: string,
  signal?: AbortSignal,
) {
  const env = await apiRequest<StudentLeadershipHistoryItem[]>(
    `/api/v1/students/${encodeURIComponent(studentId)}/leadership-history`,
    { signal },
  )
  return env.data
}

export interface StudentSearchOption {
  id: string
  nis: string
  name: string
}

export async function searchActiveStudents(search?: string) {
  const params = new URLSearchParams({
    status: 'ACTIVE',
    page: '1',
    limit: '20',
  })
  if (search?.trim()) params.set('search', search.trim())
  const env = await apiRequest<StudentSearchOption[]>(
    `/api/v1/students?${params.toString()}`,
  )
  return env.data
}
