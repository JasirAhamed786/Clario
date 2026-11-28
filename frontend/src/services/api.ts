export type CreateSessionModeBackend = 'Simulator' | 'Manual' | 'Replay'

export interface CreateSessionRequest {
  mode: CreateSessionModeBackend
  product_context: string
  scenario: string
  persona: string | null
}

export interface CreateSessionResponse {
  session_id: string
}

export interface UploadKnowledgeResponse {
  filename: string
  chunk_count: number
  total_chunks_in_collection: number
  chroma_collection_id: string
}

export interface KnowledgeQueryRequest {
  query: string
  top_k?: number
  filter_source_document?: string | null
}

export interface KnowledgeResult {
  text: string
  similarity: number
  source_document: string
  chunk_index: number
  upload_date: string
}

export interface KnowledgeQueryResponse {
  results: KnowledgeResult[]
  total_chunks_in_collection: number
}

export interface SimulatorStartRequest {
  session_id: string
  mode: CreateSessionModeBackend
  product_context: string
  scenario: string
  persona: string | null
}

export interface SimulatorStartResponse {
  session_id: string
  thread_id: string
  messages: { role: string; content: string; turn_index: number }[]
}

export interface SimulatorTurnRequest {
  session_id: string
  thread_id: string
  user_message: string
  turn_index: number
}

export interface SimulatorTurnResponse {
  session_id: string
  thread_id: string
  turn_index: number
  customer_message: string
  metadata: { tone: string }
  intent_sentiment: {
    intent: string
    emotion: string
    frustration_score: number
    satisfaction_trend: string
  } | null
  knowledge: {
    results: {
      chunk_text: string
      source_document: string
      relevance_score: number
      why_relevant: string
    }[]
    note?: string
  } | null
  frustration_level: number | null
}

export interface ConversationTurnRequest {
  session_id: string
  mode: CreateSessionModeBackend
  product_context: string
  scenario: string
  persona: string | null
  user_message: string
  turn_index: number
}

export interface ConversationTurnResponse {
  session_id: string
  mode: CreateSessionModeBackend
  turn_index: number
  intent_sentiment: {
    intent: string
    emotion: string
    frustration_score: number
    satisfaction_trend: string
  }
  knowledge: {
    results: {
      chunk_text: string
      source_document: string
      relevance_score: number
      why_relevant: string
    }[]
    note?: string
  }
  coaching: {
    coaching_tips: string[]
    suggested_response: string
    tone_feedback?: string
    communication_tips?: string[]
    confidence?: number
  }
  escalation: {
    escalation_risk: number
    risk_level: string
    reasoning: string[]
    recommended_action?: string
    alert_triggered: boolean
    score: number
  }
  customer_simulation: {
    customer_message: string
    internal_frustration_level: number
    turn_index?: number
  }
}

// ─── Milestone 3: Replay Mode ──────────────────────────────────────

export interface ReplayUploadResponse {
  session_id: string
  total_turns: number
  position: number
}

export interface ReplayNextResponse {
  session_id: string
  done: boolean
  role: 'customer' | 'agent' | null
  content: string | null
  turn_index: number
  position: number
  total_turns: number
  intent_sentiment: ConversationTurnResponse['intent_sentiment'] | null
  knowledge: ConversationTurnResponse['knowledge'] | null
  coaching: ConversationTurnResponse['coaching'] | null
  escalation: ConversationTurnResponse['escalation'] | null
  customer_simulation: ConversationTurnResponse['customer_simulation'] | null
}

// Default to localhost (not 127.0.0.1): backend CORS only allows
// FRONTEND_ORIGIN (http://localhost:5173 by default).
export const API_BASE: string = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000'

export const DEFAULT_TIMEOUT_MS = 60_000
export const SIMULATOR_TURN_TIMEOUT_MS = 120_000

async function extractErrorDetail(res: Response): Promise<string> {
  try {
    const text = await res.text()
    if (!text || !text.trim()) return res.statusText || ''
    try {
      const json = JSON.parse(text)
      const detail = json?.detail
      if (typeof detail === 'string') return detail
      if (detail != null) return JSON.stringify(detail)
    } catch {
      // not JSON — fall through to raw text
    }
    return text
  } catch {
    return res.statusText || ''
  }
}

/**
 * Shared request helper: timeout via AbortController, res.ok check with the
 * backend's `detail` in the error message, and readable network/timeout errors.
 */
export async function request<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, signal: controller.signal })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`)
    }
    throw new Error(`Cannot reach the backend at ${API_BASE}. Is it running?`)
  } finally {
    clearTimeout(timer)
  }

  if (!res.ok) {
    const detail = await extractErrorDetail(res)
    throw new Error(`HTTP ${res.status}${detail ? `: ${detail}` : ''}`)
  }
  return (await res.json()) as T
}

function postJson<T>(path: string, body: unknown, timeoutMs?: number): Promise<T> {
  return request<T>(
    path,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    timeoutMs,
  )
}

function postForm<T>(path: string, form: FormData, timeoutMs?: number): Promise<T> {
  return request<T>(path, { method: 'POST', body: form }, timeoutMs)
}

export interface SessionDetailResponse {
  session_id: string
  mode: CreateSessionModeBackend
  product_context: string
  scenario: string
  persona: string | null
  created_at: string
  status: string
}

export async function createSession(data: CreateSessionRequest): Promise<CreateSessionResponse> {
  return postJson<CreateSessionResponse>('/api/sessions/', data)
}

export async function getSession(sessionId: string): Promise<SessionDetailResponse> {
  return request<SessionDetailResponse>(`/api/sessions/${sessionId}`)
}

export interface SessionMessagesResponse {
  session_id: string
  messages: Array<{ role: 'agent' | 'customer'; content: string; turn_index: number }>
}

export async function getSessionMessages(sessionId: string): Promise<SessionMessagesResponse> {
  return request<SessionMessagesResponse>(`/api/sessions/${sessionId}/messages`)
}

export async function uploadKnowledgeBase(file: File): Promise<UploadKnowledgeResponse> {
  const formData = new FormData()
  formData.append('file', file)
  return postForm<UploadKnowledgeResponse>('/api/knowledge/upload', formData)
}

export async function queryKnowledge(query: string, sourceDoc?: string): Promise<KnowledgeQueryResponse> {
  return postJson<KnowledgeQueryResponse>('/api/knowledge/query', {
    query,
    top_k: 3,
    filter_source_document: sourceDoc || null,
  } as KnowledgeQueryRequest)
}

export async function startSimulator(data: SimulatorStartRequest): Promise<SimulatorStartResponse> {
  return postJson<SimulatorStartResponse>('/api/simulator/start', data)
}

export async function simulatorTurn(data: SimulatorTurnRequest): Promise<SimulatorTurnResponse> {
  return postJson<SimulatorTurnResponse>('/api/simulator/message', data, SIMULATOR_TURN_TIMEOUT_MS)
}

export async function conversationTurn(
  data: ConversationTurnRequest,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<ConversationTurnResponse> {
  return postJson<ConversationTurnResponse>('/api/conversation/turn', data, timeoutMs)
}

export function getSimulatorStreamUrl(sessionId: string, agentMessage: string, turnIndex: number): string {
  const params = new URLSearchParams({
    agent_message: agentMessage,
    turn_index: turnIndex.toString(),
  })
  return `${API_BASE}/api/simulator/stream/${sessionId}?${params.toString()}`
}

// ─── Milestone 3: Replay Mode ──────────────────────────────────────

export async function uploadReplayTranscript(sessionId: string, file: File): Promise<ReplayUploadResponse> {
  const formData = new FormData()
  formData.append('session_id', sessionId)
  formData.append('file', file)
  return postForm<ReplayUploadResponse>('/api/replay/upload', formData)
}

export async function replayNext(sessionId: string): Promise<ReplayNextResponse> {
  const formData = new FormData()
  formData.append('session_id', sessionId)
  return postForm<ReplayNextResponse>('/api/replay/next', formData)
}

export async function fetchHealth(): Promise<{ status: string; milestone: string }> {
  return request<{ status: string; milestone: string }>('/api/health')
}

// ─── Milestone 4: Reports & Analytics ──────────────────────────────

export interface ReportDoc {
  _id: string
  session_id: string
  mode: string
  product_context: string
  scenario: string
  interaction_summary: string
  resolution_quality_score: number
  sentiment_journey: Array<{ turn: number; customer_sentiment: string; score: number; summary: string }>
  coaching_recommendations: string[]
  escalation_triggers: string[]
  knowledge_gaps: string[]
  created_at: string
}

export interface ReportsListResponse {
  reports: ReportDoc[]
  total: number
}

export interface AnalyticsData {
  summary: {
    total_sessions: number
    completed_reports: number
    total_messages: number
    avg_resolution_score: number
  }
  intent_distribution: Array<{ intent: string; count: number }>
  frustration_trend: Array<{ session_id: string; average_frustration: number; resolution_score: number }>
  top_escalation_triggers: string[]
  identified_knowledge_gaps: string[]
}

export async function getReports(): Promise<ReportsListResponse> {
  return request<ReportsListResponse>('/api/reports')
}

export async function getReport(id: string): Promise<ReportDoc> {
  return request<ReportDoc>(`/api/reports/${id}`)
}

// Report generation runs an LLM over the whole transcript — allow longer.
export async function generateReport(sessionId: string): Promise<ReportDoc> {
  return request<ReportDoc>(`/api/reports/generate/${sessionId}`, { method: 'POST' }, SIMULATOR_TURN_TIMEOUT_MS)
}

export async function getAnalyticsDashboard(): Promise<AnalyticsData> {
  return request<AnalyticsData>('/api/analytics/dashboard')
}
