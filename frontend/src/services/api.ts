export type CreateSessionModeBackend = 'Simulator' | 'Manual' | 'Replay'

export interface CreateSessionRequest {
  mode: CreateSessionModeBackend
  // Legacy free-text fields; the backend derives them from the e-commerce
  // fields below when omitted.
  product_context?: string
  scenario?: string
  persona: string | null
  product_category?: string
  order_value?: number
  payment_method?: string
  scenario_preset?: string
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
    policy_references?: string[]
    knowledge_gap?: string
    confidence?: number
    /** "rule" when the backend fast path answered a trivial message without an LLM. */
    source?: string
  }
  escalation: {
    escalation_risk: number
    risk_level: string
    reasoning: string[]
    recommended_action?: string
    recommended_tier?: string
    triggers?: string[]
    alert_triggered: boolean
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
  // E-commerce fields (null for sessions created before the ShopNest revamp).
  product_category?: string | null
  order_value?: number | null
  payment_method?: string | null
  scenario_preset?: string | null
}

export async function listSessions(limit = 20): Promise<{ sessions: SessionDetailResponse[] }> {
  return request<{ sessions: SessionDetailResponse[] }>(`/api/sessions?limit=${limit}`)
}

export async function createSession(data: CreateSessionRequest): Promise<CreateSessionResponse> {
  return postJson<CreateSessionResponse>('/api/sessions', data)
}

export async function getSession(sessionId: string): Promise<SessionDetailResponse> {
  return request<SessionDetailResponse>(`/api/sessions/${sessionId}`)
}

export interface SessionMessagesResponse {
  session_id: string
  messages: Array<{
    role: 'agent' | 'customer'
    content: string
    turn_index: number
    // Stored analysis for customer turns (absent on older sessions).
    created_at?: string | null
    intent_sentiment?: ConversationTurnResponse['intent_sentiment'] | null
    knowledge?: ConversationTurnResponse['knowledge'] | null
    coaching?: ConversationTurnResponse['coaching'] | null
    escalation?: ConversationTurnResponse['escalation'] | null
  }>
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

export async function conversationTurn(
  data: ConversationTurnRequest,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<ConversationTurnResponse> {
  return postJson<ConversationTurnResponse>('/api/conversation/turn', data, timeoutMs)
}

// ─── Milestone 3: Replay Mode ──────────────────────────────────────

export async function uploadReplayTranscript(sessionId: string, file: File): Promise<ReplayUploadResponse> {
  const formData = new FormData()
  formData.append('session_id', sessionId)
  formData.append('file', file)
  return postForm<ReplayUploadResponse>('/api/replay/upload', formData)
}

export async function replayStatus(
  sessionId: string,
): Promise<{ session_id: string; total_turns: number; position: number; done: boolean }> {
  return request(`/api/replay/status/${sessionId}`)
}

export async function replayNext(sessionId: string): Promise<ReplayNextResponse> {
  const formData = new FormData()
  formData.append('session_id', sessionId)
  // A customer line runs the full coaching pipeline: same timeout as a Simulator turn.
  return postForm<ReplayNextResponse>('/api/replay/next', formData, SIMULATOR_TURN_TIMEOUT_MS)
}

/** True when a request() error was an HTTP status in `statuses`. */
export function isHttpStatus(err: unknown, ...statuses: number[]): boolean {
  const msg = err instanceof Error ? err.message : ''
  return statuses.some((s) => msg.startsWith(`HTTP ${s}`))
}

export async function fetchHealth(): Promise<{ status: string; domain: string; brand: string }> {
  return request<{ status: string; domain: string; brand: string }>('/api/health')
}

// ─── Domain (ShopNest company profile) ────────────────────────────

export interface Persona { id: string; label: string; description: string }
export interface ScenarioPreset { id: string; label: string; intent: string; category: string; description: string }

export interface CompanyProfile {
  brand: string
  tagline: string
  type: string
  currency: string
  currency_symbol: string
  headquarters: string
  categories: string[]
  support_channels: Record<string, string>
  id_formats: { order_id: string; ticket_id: string }
  membership: { name: string; price: string; benefits: string[] }
  delivery: { standard: string; express: string; serviceability: string }
  returns: { window_default: string; window_fashion: string; non_returnable: string[] }
  exchanges: string
  refunds: { trigger: string; upi_wallet: string; cards_netbanking: string; cod: string }
  payment_debited_no_order: string
  cod: { max_order_value: string; handling_fee: string; restrictions: string }
  cancellation: string
  damaged_wrong_item: string
  warranty: string
  coupons: { rules: string[]; goodwill_coupon_limit: string }
  goodwill_limits: { tier1: string; tier2: string; above: string }
  escalation_matrix: Array<{ level: string; owner: string; sla: string }>
  mandatory_escalation_triggers: string[]
  tone_guidelines: string[]
}

export interface DomainInfo {
  domain_name: string
  company_profile: CompanyProfile
  intents: string[]
  intent_labels: Record<string, string>
  product_categories: string[]
  payment_methods: string[]
  personas: Persona[]
  scenario_presets: ScenarioPreset[]
  defaults: {
    product_category: string
    order_value: number
    payment_method: string
    scenario_preset: string
    persona: string
  }
}

export async function getDomain(): Promise<DomainInfo> {
  return request<DomainInfo>('/api/domain')
}

// ─── Knowledge documents ──────────────────────────────────────────

export interface KnowledgeDocument {
  filename: string
  chunk_count: number
  upload_date: string
  source?: string | null
}

export async function getKnowledgeDocuments(): Promise<{ documents: KnowledgeDocument[]; total_chunks_in_collection: number }> {
  return request<{ documents: KnowledgeDocument[]; total_chunks_in_collection: number }>('/api/knowledge/documents')
}

// ─── Milestone 4: Reports & Analytics ──────────────────────────────

export interface ReportDoc {
  _id: string
  session_id: string
  mode: string
  product_context: string
  scenario: string
  interaction_summary: string
  resolution_quality_score: number | null
  sentiment_journey: Array<{ turn: number; customer_sentiment: string; score: number; summary: string }>
  coaching_recommendations: string[]
  escalation_triggers: string[]
  knowledge_gaps: string[]
  created_at: string
  persona?: string | null
  total_turns?: number
  // Added by the ShopNest revamp; absent on older reports.
  rubric_scores?: Record<string, number>
  is_fallback?: boolean
  note?: string | null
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
    fallback_reports_excluded?: number
  }
  intent_distribution: Array<{ intent: string; key?: string; count: number }>
  frustration_trend: Array<{ session_id: string; average_frustration: number | null; resolution_score: number | null }>
  top_escalation_triggers: string[]
  top_escalation_trigger_counts?: Array<{ trigger: string; count: number }>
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

// ─── Coaching feed & escalation alerts (read from persisted turns) ─

export interface CoachingFeedItem {
  turn_index: number
  customer_message: string
  intent: string | null
  coaching: ConversationTurnResponse['coaching'] | null
}

export async function getCoachingFeed(sessionId: string): Promise<{ session_id: string; items: CoachingFeedItem[] }> {
  return request<{ session_id: string; items: CoachingFeedItem[] }>(`/api/coaching/feed/${sessionId}`)
}

export interface KnowledgeExplanation {
  why_relevant: string
  /** "llm" (AI explanation, cached server-side) or "rule" (AI unavailable). */
  source: string
  cached: boolean
}

/** AI explanation for one knowledge card; called only when the card is expanded. */
export async function explainKnowledge(sessionId: string, turnIndex: number, index: number): Promise<KnowledgeExplanation> {
  const q = new URLSearchParams({ session_id: sessionId, turn_index: String(turnIndex), index: String(index) })
  return request<KnowledgeExplanation>(`/api/knowledge/explain?${q}`)
}

export interface EscalationAlertItem {
  session_id: string
  turn_index: number
  risk: 'low' | 'medium' | 'high'
  score: number
  reasons: string[]
  recommended_action?: string | null
  recommended_tier?: string | null
  customer_message: string
}

export async function getEscalationAlerts(minLevel: 'medium' | 'high' = 'medium'): Promise<{ alerts: EscalationAlertItem[] }> {
  return request<{ alerts: EscalationAlertItem[] }>(`/api/escalation/alerts?min_level=${minLevel}`)
}
