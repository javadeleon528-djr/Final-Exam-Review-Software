export type MasteryStatus = 'not_started' | 'not_mastered' | 'basic' | 'mastered'
export type Priority = 'normal' | 'important'

export type Course = {
  id: string
  name: string
  description: string | null
  created_at: string
  archived_at: string | null
}

export type Source = {
  id: string
  course_id: string
  kind: 'link' | 'note'
  title: string
  uri: string | null
  note_text: string | null
  status: 'registered'
  created_at: string
}

export type Point = {
  id: string
  course_id: string
  parent_id: string | null
  node_type: 'chapter' | 'point'
  name: string
  sort_order: number
  self_status: MasteryStatus | null
  ai_status: MasteryStatus | null
  version: number | null
}

export type Exam = {
  id: string
  course_id: string
  name: string
  exam_date: string
}

export type ScopeItem = {
  point_id: string
  included: boolean
  priority: Priority
}

export type ScopeDraft = {
  exam_id: string
  draft_version: number
  included_count: number
  important_count: number
  items: ScopeItem[]
  updated_at: string | null
}

export type ScopeVersion = {
  exam_id: string
  scope_version: number
  items: ScopeItem[]
  confirmed_at: string
}

type ErrorBody = {
  error?: {
    code?: string
    message?: string
    details?: Record<string, unknown>
    request_id?: string
  }
}

export class ApiError extends Error {
  status: number
  code: string
  details?: Record<string, unknown>

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

const retryKeys = new Map<string, string>()

function mutationSignature(method: string, path: string, body: unknown): string {
  return `${method} ${path} ${JSON.stringify(body)}`
}

async function request<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PUT'; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const method = options.method ?? 'GET'
  const writing = method !== 'GET'
  const signature = writing ? mutationSignature(method, path, options.body) : ''
  const key = writing ? retryKeys.get(signature) ?? crypto.randomUUID() : undefined
  if (key) retryKeys.set(signature, key)

  let response: Response
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      headers: {
        ...(writing ? { 'Content-Type': 'application/json', 'Idempotency-Key': key! } : {}),
      },
      body: writing ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    // 网络中断时不知道服务端是否完成写入；下次相同请求继续使用原键。
    throw new ApiError(0, 'NETWORK_ERROR', '无法连接本机服务，请检查服务后重试。')
  }

  let payload: { data?: T } & ErrorBody
  try {
    payload = (await response.json()) as { data?: T } & ErrorBody
  } catch {
    if (writing) retryKeys.delete(signature)
    throw new ApiError(response.status, 'INVALID_RESPONSE', '服务返回了无法识别的数据。')
  }
  if (!response.ok) {
    if (writing && payload.error?.code !== 'REQUEST_IN_PROGRESS') retryKeys.delete(signature)
    throw new ApiError(
      response.status,
      payload.error?.code ?? 'HTTP_ERROR',
      payload.error?.message ?? `请求失败（${response.status}）`,
      payload.error?.details,
    )
  }
  if (writing) retryKeys.delete(signature)
  if (payload.data === undefined) throw new ApiError(response.status, 'INVALID_RESPONSE', '服务缺少 data 字段。')
  return payload.data
}

export const api = {
  health: () => request<{ status: 'ok'; database: 'ok' }>('/health'),
  courses: () => request<Course[]>('/courses'),
  createCourse: (name: string, description: string) =>
    request<Course>('/courses', { method: 'POST', body: { name, description: description || null } }),
  sources: (courseId: string) => request<Source[]>(`/courses/${courseId}/sources`),
  createSource: (courseId: string, body: { kind: 'link' | 'note'; title: string; uri?: string; note_text?: string }) =>
    request<Source>(`/courses/${courseId}/sources`, { method: 'POST', body }),
  points: (courseId: string) => request<{ course_id: string; points: Point[] }>(`/courses/${courseId}/points`),
  createPoint: (courseId: string, body: { name: string; node_type: 'chapter' | 'point'; parent_id: string | null }) =>
    request<Point>(`/courses/${courseId}/points`, { method: 'POST', body }),
  updateMastery: (pointId: string, selfStatus: MasteryStatus, expectedVersion: number) =>
    request<Point>(`/points/${pointId}/self-status`, {
      method: 'PUT', body: { self_status: selfStatus, expected_version: expectedVersion },
    }),
  exams: (courseId: string) => request<Exam[]>(`/courses/${courseId}/exams`),
  createExam: (courseId: string, name: string, examDate: string) =>
    request<Exam>(`/courses/${courseId}/exams`, { method: 'POST', body: { name, exam_date: examDate } }),
  draft: (examId: string) => request<ScopeDraft>(`/exams/${examId}/scope-draft`),
  saveDraft: (examId: string, expectedVersion: number, items: ScopeItem[]) =>
    request<ScopeDraft>(`/exams/${examId}/scope-draft`, {
      method: 'PUT', body: { expected_version: expectedVersion, items },
    }),
  confirmScope: (examId: string, expectedDraftVersion: number) =>
    request<ScopeVersion>(`/exams/${examId}/scope-confirmations`, {
      method: 'POST', body: { expected_draft_version: expectedDraftVersion },
    }),
  scope: (examId: string, version?: number) =>
    request<ScopeVersion>(`/exams/${examId}/scope${version ? `?version=${version}` : ''}`),
}
