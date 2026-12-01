import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useCallback,
  useReducer,
  useRef,
  type ReactNode,
} from 'react'
import {
  createSession,
  startSimulator,
  getSession,
  getSessionMessages,
  conversationTurn,
  uploadReplayTranscript as apiUploadReplayTranscript,
  replayNext,
  replayStatus,
  SIMULATOR_TURN_TIMEOUT_MS,
  isHttpStatus,
  type CreateSessionModeBackend,
  type SessionDetailResponse,
} from '../services/api'

// ─── Types ────────────────────────────────────────────────────────

export type TurnStatus = 'idle' | 'pending' | 'error'

export interface SessionConfig {
  mode: CreateSessionModeBackend
  product_context?: string
  scenario?: string
  persona: string | null
  product_category?: string
  order_value?: number
  payment_method?: string
  scenario_preset?: string
}

// Active session id survives a page refresh (per tab). Storage may be
// unavailable (private mode / blocked), so every access is guarded.
const ACTIVE_SESSION_KEY = 'clario-active-session'
function storeActiveSession(id: string | null) {
  try {
    if (id) sessionStorage.setItem(ACTIVE_SESSION_KEY, id)
    else sessionStorage.removeItem(ACTIVE_SESSION_KEY)
  } catch {
    /* storage unavailable: refresh simply won't restore */
  }
}
function readActiveSession(): string | null {
  try {
    return sessionStorage.getItem(ACTIVE_SESSION_KEY)
  } catch {
    return null
  }
}

export interface ChatMessage {
  role: 'customer' | 'agent' | 'system'
  content: string
  turnIndex: number
  // Set true for the agent's own message rendered optimistically (before the
  // backend pipeline resolves). The confirmed message replaces it on success.
  optimistic?: boolean
// Temporary client-side id so TURN_ERROR can flag the optimistic message.
  tempId?: string
  // Set true when the optimistic send ultimately failed (TURN_ERROR).
  sendFailed?: boolean
  // Client-side timestamp (ISO). Restored history has none.
  createdAt?: string
  intentSentiment?: {
    intent: string
    emotion: string
    frustration_score: number
    satisfaction_trend: string
  } | null
  knowledge?: {
    results: {
      chunk_text: string
      source_document: string
      relevance_score: number
      why_relevant: string
    }[]
    note?: string
  } | null
  frustrationLevel?: number | null
}

export interface IntentSentimentResult {
  intent: string
  emotion: string
  frustration_score: number
  satisfaction_trend: string
}

export interface KnowledgeResult {
  results: {
    chunk_text: string
    source_document: string
    relevance_score: number
    why_relevant: string
    /** AI explanation, present once a card has been expanded (cached server-side). */
    why_relevant_llm?: string
  }[]
  note?: string
  /** The pipeline turn these results belong to (used to fetch AI explanations). */
  turn_index?: number
}

export interface CoachingSuggestion {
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

export interface EscalationResult {
  escalation_risk: number
  risk_level: string
  reasoning: string[]
  recommended_action?: string
  recommended_tier?: string
  triggers?: string[]
  alert_triggered: boolean
  score: number
}

export interface EscalationHistoryEntry {
  turnIndex: number
  escalation: EscalationResult
  timestamp: string
  // True for low-risk filler entries added when the backend returned no
  // escalation result — excluded from alert counts and the queue.
  placeholder?: boolean
}

interface SessionState {
  sessionId: string | null
  threadId: string | null
  sessionMode: CreateSessionModeBackend | null
  // Config captured at start/load time so submitTurn() can pass real values.
  // The backend conversation_turn handler does NOT fall back to stored session
  // values — it passes req.product_context/scenario/persona straight into the
  // pipeline, so we must send the real values, not blanks.
  productContext: string
  scenario: string
  persona: string | null
  isSessionActive: boolean
  messages: ChatMessage[]
  latestIntentSentiment: IntentSentimentResult | null
  latestKnowledgeResults: KnowledgeResult | null
  latestCoachingSuggestion: CoachingSuggestion | null
  latestEscalation: EscalationResult | null
  escalationHistory: EscalationHistoryEntry[]
  turnStatus: TurnStatus
  // Incremented once per successful TURN_SUCCESS / MANUAL_TURN_SUCCESS — NOT
  // derived from messages.length (each Simulator turn appends 2 messages:
  // agent + customer; Manual/Replay turns append only 1).
  turnCount: number
  // ── Milestone 3: Replay mode step-through state ──
  replayTotal: number
  replayPosition: number
  replayDone: boolean
  // Real error message from the last failed turn / replay step (shown in the
  // Live Console error banner). Cleared on the next successful action.
  lastError: string | null
  // E-commerce details of the active session (null for old sessions).
  productCategory: string | null
  orderValue: number | null
  paymentMethod: string | null
  // True while an active session is being restored after a refresh.
  restoring: boolean
}

const INITIAL_STATE: SessionState = {
  sessionId: null,
  threadId: null,
  sessionMode: null,
  productContext: '',
  scenario: '',
  persona: null,
  isSessionActive: false,
  messages: [],
  latestIntentSentiment: null,
  latestKnowledgeResults: null,
  latestCoachingSuggestion: null,
  latestEscalation: null,
  escalationHistory: [],
  turnStatus: 'idle',
  turnCount: 0,
  replayTotal: 0,
  replayPosition: 0,
  replayDone: false,
  lastError: null,
  productCategory: null,
  orderValue: null,
  paymentMethod: null,
  restoring: false,
}

// ─── Actions ──────────────────────────────────────────────────────

type SessionAction =
  | {
      type: 'SESSION_STARTED'
      sessionId: string
      threadId: string
      mode: CreateSessionModeBackend
      productContext: string
      scenario: string
      persona: string | null
      messages: ChatMessage[]
      productCategory?: string | null
      orderValue?: number | null
      paymentMethod?: string | null
      // Restored analysis when reloading a persisted session.
      restored?: {
        intentSentiment: IntentSentimentResult | null
        knowledge: KnowledgeResult | null
        coaching: CoachingSuggestion | null
        escalation: EscalationResult | null
        escalationHistory: EscalationHistoryEntry[]
      }
    }
  | { type: 'RESTORE_START' }
  | { type: 'RESTORE_DONE' }
  | {
      type: 'AGENT_MESSAGE_SENT'
      payload: {
        content: string
        tempId: string
        turnIndex: number
      }
    }
  | { type: 'TURN_PENDING' }
  | {
      type: 'TURN_SUCCESS'
      payload: {
        agentMessage: string
        agentMessageTempId?: string
        customerMessage: string
        customerTurnIndex: number
        intentSentiment: IntentSentimentResult | null
        knowledge: KnowledgeResult | null
        coaching: CoachingSuggestion | null
        escalation: EscalationResult | null
        frustrationLevel: number | null
      }
    }
  | { type: 'TURN_ERROR'; message: string; failedTempId?: string }
  // ── Milestone 3: Manual mode — one pasted customer message = one turn,
  // no separate agent bubble is created (the agent's real reply happens in
  // whatever external channel they're actually using).
  | {
      type: 'MANUAL_TURN_SUCCESS'
      payload: {
        customerMessage: string
        turnIndex: number
        intentSentiment: IntentSentimentResult | null
        knowledge: KnowledgeResult | null
        coaching: CoachingSuggestion | null
        escalation: EscalationResult | null
        frustrationLevel: number | null
      }
    }
  // ── Milestone 3: Replay mode — transcript loaded / stepped through ──
  | { type: 'REPLAY_LOADED'; total: number; position?: number; reset?: boolean }
  | {
      type: 'REPLAY_STEP_SUCCESS'
      payload: {
        role: 'customer' | 'agent'
        content: string
        turnIndex: number
        position: number
        total: number
        intentSentiment: IntentSentimentResult | null
        knowledge: KnowledgeResult | null
        coaching: CoachingSuggestion | null
        escalation: EscalationResult | null
        frustrationLevel: number | null
      }
    }
  | { type: 'REPLAY_ERROR'; message: string }
  | { type: 'SESSION_ENDED' }

function reducer(state: SessionState, action: SessionAction): SessionState {
  switch (action.type) {
    case 'SESSION_STARTED':
      return {
        ...INITIAL_STATE,
        sessionId: action.sessionId,
        threadId: action.threadId,
        sessionMode: action.mode,
        productContext: action.productContext,
        scenario: action.scenario,
        persona: action.persona,
        isSessionActive: true,
        messages: action.messages,
        productCategory: action.productCategory ?? null,
        orderValue: action.orderValue ?? null,
        paymentMethod: action.paymentMethod ?? null,
        latestIntentSentiment: action.restored?.intentSentiment ?? null,
        latestKnowledgeResults: action.restored?.knowledge ?? null,
        latestCoachingSuggestion: action.restored?.coaching ?? null,
        latestEscalation: action.restored?.escalation ?? null,
        escalationHistory: action.restored?.escalationHistory ?? [],
        turnStatus: 'idle',
        // Next turn index = highest persisted turn + 1 (0 for an empty
        // session). In Simulator mode the opening customer message is turn 0,
        // so the first agent reply is turn 1 and its customer reply turn 2.
        turnCount: action.messages.length
          ? Math.max(...action.messages.map(m => m.turnIndex)) + 1
          : 0,
      }

    case 'RESTORE_START':
      return { ...state, restoring: true }

    case 'RESTORE_DONE':
      return { ...state, restoring: false }

    case 'AGENT_MESSAGE_SENT':
      // Optimistic render: the agent sees their own message the instant they
      // hit send, before the backend pipeline resolves. Marked optimistic so
      // TURN_SUCCESS can reconcile (replace) it instead of duplicating.
      // A previous failed send is dropped (its text was restored to the draft
      // for the retry), so a retry never shows two bubbles for one turn.
      return {
        ...state,
        messages: [
          ...state.messages.filter((m) => !m.sendFailed),
          {
            role: 'agent',
            content: action.payload.content,
            turnIndex: action.payload.turnIndex,
            optimistic: true,
            tempId: action.payload.tempId,
            createdAt: new Date().toISOString(),
          },
        ],
      }

    case 'TURN_PENDING':
      return { ...state, turnStatus: 'pending', lastError: null }

    case 'TURN_SUCCESS': {
      const {
        agentMessage,
        agentMessageTempId,
        customerMessage,
        customerTurnIndex,
        intentSentiment,
        knowledge,
        coaching,
        escalation,
        frustrationLevel,
      } = action.payload

      const customerMsg: ChatMessage = {
        role: 'customer',
        content: customerMessage,
        turnIndex: customerTurnIndex,
        intentSentiment,
        knowledge,
        frustrationLevel,
        createdAt: new Date().toISOString(),
      }

      // Reconcile the optimistic agent message: if a matching optimistic
      // message exists (matched by tempId), replace it with the confirmed one
      // (same content, optimistic flag cleared). Otherwise append the agent
      // message normally (e.g. when no optimistic message exists).
      let nextMessages: ChatMessage[]
      if (agentMessageTempId) {
        let replaced = false
        nextMessages = state.messages.map((m) => {
          if (!replaced && m.optimistic && m.tempId === agentMessageTempId) {
            replaced = true
            return {
              role: 'agent',
              content: agentMessage,
              turnIndex: customerTurnIndex - 1,
              // Keep the tempId: it is the bubble's React key, so the confirmed
              // message doesn't remount (flicker) when it replaces the optimistic one.
              tempId: agentMessageTempId,
              createdAt: new Date().toISOString(),
            }
          }
          return m
        })
        if (!replaced) {
          nextMessages = [
            ...nextMessages,
            {
              role: 'agent',
              content: agentMessage,
              turnIndex: customerTurnIndex - 1,
              createdAt: new Date().toISOString(),
            },
          ]
        }
      } else {
        nextMessages = [
          ...state.messages,
          {
            role: 'agent',
            content: agentMessage,
            turnIndex: customerTurnIndex - 1,
            createdAt: new Date().toISOString(),
          },
        ]
      }
      // An empty simulated reply is not persisted by the backend: don't show an
      // empty bubble, and keep the next turn index aligned with the database.
      if (customerMessage) nextMessages = [...nextMessages, customerMsg]

      const historyEntry: EscalationHistoryEntry = escalation
        ? {
            turnIndex: customerTurnIndex,
            escalation,
            timestamp: new Date().toISOString(),
          }
        : {
            turnIndex: customerTurnIndex,
            escalation: {
              escalation_risk: 0,
              risk_level: 'low',
              reasoning: [],
              alert_triggered: false,
              score: 0,
            },
            timestamp: new Date().toISOString(),
            placeholder: true,
          }

      return {
        ...state,
        messages: nextMessages,
        latestIntentSentiment: intentSentiment,
        latestKnowledgeResults: knowledge,
        latestCoachingSuggestion: coaching,
        latestEscalation: escalation,
        escalationHistory: [...state.escalationHistory, historyEntry],
        turnStatus: 'idle',
        // BUG FIX (was: state.turnCount + 1): the backend assigns
        // agent turn_index = N and customer turn_index = N + 1 (see
        // simulator_agent.py). The next agent message must start at
        // customerTurnIndex + 1, not turnCount + 1 — otherwise round
        // (N+1)'s agent message reuses the same turn_index as round
        // N's customer message, causing duplicate turn labels in the
        // Reports/Summary Agent's sentiment journey.
        turnCount: customerMessage ? customerTurnIndex + 1 : customerTurnIndex,
      }
    }
    case 'TURN_ERROR': {
      // Flag the optimistic agent message as failed so the user sees a clear
      // "failed to send" indicator instead of a message that silently never
      // reached the backend.
      const failedTempId = action.failedTempId
      const messages = failedTempId
        ? state.messages.map((m) =>
            m.optimistic && m.tempId === failedTempId
              ? { ...m, optimistic: false, sendFailed: true }
              : m
          )
        : state.messages
      return { ...state, messages, turnStatus: 'error', lastError: action.message }
    }

    case 'MANUAL_TURN_SUCCESS': {
      // Manual mode: one pasted customer message = one turn. No agent
      // bubble is created here — the agent's real reply happens outside
      // Clario (in whatever live channel they're actually supporting the
      // customer through). Clario's job in this mode is purely to analyze
      // the real customer message and surface coaching + escalation.
      const {
        customerMessage,
        turnIndex,
        intentSentiment,
        knowledge,
        coaching,
        escalation,
        frustrationLevel,
      } = action.payload

      const customerMsg: ChatMessage = {
        role: 'customer',
        content: customerMessage,
        turnIndex,
        intentSentiment,
        knowledge,
        frustrationLevel,
        createdAt: new Date().toISOString(),
      }

      const historyEntry: EscalationHistoryEntry = escalation
        ? { turnIndex, escalation, timestamp: new Date().toISOString() }
        : {
            turnIndex,
            escalation: {
              escalation_risk: 0,
              risk_level: 'low',
              reasoning: [],
              alert_triggered: false,
              score: 0,
            },
            timestamp: new Date().toISOString(),
            placeholder: true,
          }

      return {
        ...state,
        messages: [...state.messages, customerMsg],
        latestIntentSentiment: intentSentiment,
        latestKnowledgeResults: knowledge,
        latestCoachingSuggestion: coaching,
        latestEscalation: escalation,
        escalationHistory: [...state.escalationHistory, historyEntry],
        turnStatus: 'idle',
        // Next turn = this turn + 1 (don't rely on the backend echoing turnCount).
        turnCount: turnIndex + 1,
      }
    }

    case 'REPLAY_LOADED':
      return {
        ...state,
        // A (re-)uploaded transcript starts from scratch: the backend cleared the
        // session's previous messages, so clear the console's copy too.
        ...(action.reset
          ? {
              messages: [],
              latestIntentSentiment: null,
              latestKnowledgeResults: null,
              latestCoachingSuggestion: null,
              latestEscalation: null,
              escalationHistory: [],
              turnCount: 0,
            }
          : {}),
        replayTotal: action.total,
        replayPosition: action.position ?? 0,
        replayDone: action.total > 0 && (action.position ?? 0) >= action.total,
        turnStatus: 'idle',
        lastError: null,
      }

    case 'REPLAY_STEP_SUCCESS': {
      const {
        role,
        content,
        turnIndex,
        position,
        total,
        intentSentiment,
        knowledge,
        coaching,
        escalation,
        frustrationLevel,
      } = action.payload

      // Nothing left to step through — just refresh position/done state.
      if (!content) {
        return {
          ...state,
          replayPosition: position,
          replayTotal: total,
          replayDone: position >= total,
          turnStatus: 'idle',
        }
      }

      const newMsg: ChatMessage = {
        role,
        content,
        turnIndex,
        intentSentiment,
        knowledge,
        frustrationLevel,
        createdAt: new Date().toISOString(),
      }

      const historyEntry: EscalationHistoryEntry | null =
        role === 'customer' && escalation
          ? { turnIndex, escalation, timestamp: new Date().toISOString() }
          : null

      return {
        ...state,
        messages: [...state.messages, newMsg],
        latestIntentSentiment: intentSentiment ?? state.latestIntentSentiment,
        latestKnowledgeResults: knowledge ?? state.latestKnowledgeResults,
        latestCoachingSuggestion: coaching ?? state.latestCoachingSuggestion,
        latestEscalation: escalation ?? state.latestEscalation,
        escalationHistory: historyEntry
          ? [...state.escalationHistory, historyEntry]
          : state.escalationHistory,
        replayPosition: position,
        replayTotal: total,
        replayDone: position >= total,
        turnStatus: 'idle',
      }
    }

    case 'REPLAY_ERROR':
      return { ...state, turnStatus: 'error', lastError: action.message }

    case 'SESSION_ENDED':
      return { ...INITIAL_STATE }

    default:
      return state
  }
}

// ─── Context ──────────────────────────────────────────────────────

export interface SessionContextValue extends SessionState {
  startSession: (config: SessionConfig) => Promise<void>
  submitTurn: (message: string) => Promise<void>
  // Milestone 3: Manual mode — submit a pasted REAL customer message.
  submitManualMessage: (customerMessage: string) => Promise<void>
  // Milestone 3: Replay mode — upload a transcript, then step through it.
  uploadReplayTranscript: (file: File) => Promise<void>
  advanceReplay: () => Promise<void>
  endSession: () => void
  loadExistingSession: (sessionId: string) => Promise<void>
}

const SessionContext = createContext<SessionContextValue | undefined>(undefined)

// ─── Helpers ──────────────────────────────────────────────────────

function mapCoaching(raw: any): CoachingSuggestion | null {
  if (!raw) return null
  const coachingTips = raw.coaching_tips?.length
    ? raw.coaching_tips
    : (raw.communication_tips ?? [])
  // The backend sends coaching_tips as an alias of communication_tips; drop
  // the duplicate so the Coaching Feed doesn't render the same tips twice.
  const commTips: string[] | undefined = raw.communication_tips
  const sameTips =
    Array.isArray(commTips) &&
    commTips.length === coachingTips.length &&
    commTips.every((t: string, i: number) => t === coachingTips[i])
  return {
    coaching_tips: coachingTips,
    suggested_response: raw.suggested_response ?? '',
    tone_feedback: raw.tone_feedback,
    communication_tips: sameTips ? undefined : commTips,
    policy_references: Array.isArray(raw.policy_references) ? raw.policy_references : [],
    knowledge_gap: raw.knowledge_gap || undefined,
    confidence: raw.confidence,
    source: raw.source,
  }
}

function mapEscalation(raw: any): EscalationResult | null {
  if (!raw) return null
  const riskValue = typeof raw.escalation_risk === 'number' ? raw.escalation_risk : 0
  return {
    escalation_risk: riskValue,
    risk_level: raw.risk_level ?? 'low',
    reasoning: raw.reasoning ?? [],
    recommended_action: raw.recommended_action,
    recommended_tier: raw.recommended_tier,
    triggers: Array.isArray(raw.triggers) ? raw.triggers : [],
    alert_triggered: raw.alert_triggered ?? (raw.risk_level === 'high'),
    score: riskValue,
  }
}

// ─── Provider ─────────────────────────────────────────────────────

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, INITIAL_STATE)

  // Latest committed state, readable after an await. A response that arrives
  // after the session was ended or switched must not be applied (F1).
  const stateRef = useRef(state)
  stateRef.current = state
  const isCurrent = (sessionId: string) => stateRef.current.sessionId === sessionId

  // Concurrent loads of the same session (deep link + restore, StrictMode) share
  // one request instead of racing each other (F3).
  const inflightLoads = useRef(new Map<string, Promise<void>>())

  // A session created by a start attempt that then failed (reused on retry).
  const pendingStart = useRef<{ key: string; sessionId: string } | null>(null)

  const loadSession = useCallback(async (sessionId: string): Promise<void> => {
    const id = sessionId.trim()
    const existing = inflightLoads.current.get(id)
    if (existing) return existing
    const run = (async () => {
    if (!id) {
      throw new Error('Session ID is required')
    }

    try {
      const sessionDetail: SessionDetailResponse = await getSession(id)

      // Restore persisted history instead of regenerating the conversation.
      const history = await getSessionMessages(sessionDetail.session_id)
      let threadId = `local-${Date.now()}`
      let firstMessages: ChatMessage[] = history.messages.map(m => ({
        role: m.role,
        content: m.content,
        turnIndex: m.turn_index,
        createdAt: m.created_at ?? undefined,
        intentSentiment: m.intent_sentiment ?? null,
        knowledge: m.knowledge ?? null,
      }))

      // Rebuild the insights panel + escalation queue from stored turns.
      const analysed = history.messages.filter(m => m.role === 'customer' && (m.intent_sentiment || m.escalation))
      const last = analysed[analysed.length - 1]
      const restored = {
        intentSentiment: last?.intent_sentiment ?? null,
        knowledge: last?.knowledge ?? null,
        coaching: mapCoaching(last?.coaching),
        escalation: mapEscalation(last?.escalation),
        escalationHistory: analysed
          .filter(m => m.escalation)
          .map(m => ({
            turnIndex: m.turn_index,
            escalation: mapEscalation(m.escalation)!,
            timestamp: m.created_at || new Date().toISOString(),
          })),
      }

      // Only a brand-new Simulator session needs an opening message
      // generated (the backend call is idempotent for turn 0 anyway).
      if (sessionDetail.mode === 'Simulator' && firstMessages.length === 0) {
        const simResult = await startSimulator({
          session_id: sessionDetail.session_id,
          mode: sessionDetail.mode,
          product_context: sessionDetail.product_context,
          scenario: sessionDetail.scenario,
          persona: sessionDetail.persona,
        })
        threadId = simResult.thread_id

        const firstMsg = simResult.messages[0]
        firstMessages = firstMsg
          ? [{
              role: 'customer',
              content: firstMsg.content,
              turnIndex: firstMsg.turn_index,
            }]
          : []
      }

      dispatch({
        type: 'SESSION_STARTED',
        sessionId: sessionDetail.session_id,
        threadId,
        mode: sessionDetail.mode,
        productContext: sessionDetail.product_context,
        scenario: sessionDetail.scenario,
        persona: sessionDetail.persona,
        messages: firstMessages,
        productCategory: sessionDetail.product_category ?? null,
        orderValue: sessionDetail.order_value ?? null,
        paymentMethod: sessionDetail.payment_method ?? null,
        restored,
      })
      storeActiveSession(sessionDetail.session_id)

      // Replay: restore step-through progress (404 = no transcript yet).
      if (sessionDetail.mode === 'Replay') {
        try {
          const st = await replayStatus(sessionDetail.session_id)
          dispatch({ type: 'REPLAY_LOADED', total: st.total_turns, position: st.position })
        } catch (err) {
          // 404 = no transcript uploaded yet. Anything else (network, 500) is a
          // real error: don't silently show the upload form, which would invite
          // a re-upload that resets the transcript.
          if (!isHttpStatus(err, 404)) {
            dispatch({ type: 'REPLAY_ERROR', message: 'Could not load replay progress. Reload to try again.' })
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load existing session'
      throw new Error(msg)
    }
    })()
    inflightLoads.current.set(id, run)
    try {
      await run
    } finally {
      inflightLoads.current.delete(id)
    }
  }, [])

  // After a failed or conflicting turn, re-sync from the server if the backend
  // did store the turn (e.g. it finished after the client timed out), so the
  // console and the next turn_index match the database (F2).
  const resyncAfterError = async (sessionId: string, attemptedTurn: number) => {
    try {
      const { messages } = await getSessionMessages(sessionId)
      if (isCurrent(sessionId) && messages.some((m) => m.turn_index >= attemptedTurn)) {
        await loadSession(sessionId)
        return true
      }
    } catch {
      /* keep the error state; the user can retry */
    }
    return false
  }

  const value = useMemo<SessionContextValue>(() => {
    return {
      ...state,

      // ── startSession: create a new session + (Simulator only) start the simulator ──
      async startSession(config: SessionConfig) {
        try {
          // 1. Create the session. If a previous attempt with the same config
          // created it but then failed (e.g. the simulator call), reuse it
          // instead of orphaning it and creating another one (F13).
          const key = JSON.stringify(config)
          const reuse = pendingStart.current?.key === key ? pendingStart.current.sessionId : null
          const sessionId = reuse ?? (await createSession(config)).session_id
          pendingStart.current = { key, sessionId }
          // Read back the stored session: the backend derives
          // product_context / scenario from the e-commerce fields.
          const detail = await getSession(sessionId)

          let threadId = ''
          let firstMessages: ChatMessage[] = []

          if (config.mode === 'Simulator') {
            // 2. Start the simulator and get the first customer message.
            // Manual/Replay modes never call this — there is no AI-generated
            // welcome message in either: Manual starts empty until the agent
            // pastes the first real customer message; Replay starts empty
            // until a transcript is uploaded and stepped through.
            const simResult = await startSimulator({
              session_id: sessionId,
              mode: config.mode,
              product_context: detail.product_context,
              scenario: detail.scenario,
              persona: detail.persona,
            })
            threadId = simResult.thread_id

            const firstMsg = simResult.messages[0]
            firstMessages = firstMsg
              ? [{
                  role: 'customer',
                  content: firstMsg.content,
                  turnIndex: firstMsg.turn_index,
                }]
              : []
          } else {
            threadId = `local-${Date.now()}`
          }

          dispatch({
            type: 'SESSION_STARTED',
            sessionId,
            threadId,
            mode: config.mode,
            productContext: detail.product_context,
            scenario: detail.scenario,
            persona: detail.persona,
            messages: firstMessages,
            productCategory: detail.product_category ?? null,
            orderValue: detail.order_value ?? null,
            paymentMethod: detail.payment_method ?? null,
          })
          storeActiveSession(sessionId)
          pendingStart.current = null
        } catch (err) {
          // Propagate so the caller can surface the error in the UI form.
          const msg = err instanceof Error ? err.message : 'Failed to start session'
          throw new Error(msg)
        }
      },

      // ── submitTurn: single full-pipeline call per turn (Simulator mode) ──
      async submitTurn(message: string) {
        if (!state.isSessionActive || !state.sessionId) {
          console.warn('[SessionContext] submitTurn ignored — no active session (isSessionActive=false)')
          return
        }

const trimmed = message.trim()
        if (!trimmed) {
          console.warn('[SessionContext] submitTurn ignored — empty message')
          return
        }

        // Optimistic UI (Bug 3): render the agent's own message the instant they
        // hit send, before the backend pipeline resolves. The tempId lets the
        // reducer reconcile/flag this message when the turn settles.
        const sid = state.sessionId
        const attemptedTurn = state.turnCount
        const tempId = `agent-${Date.now()}`
        dispatch({
          type: 'AGENT_MESSAGE_SENT',
          payload: {
            content: trimmed,
            tempId,
            turnIndex: state.turnCount,
          },
        })

        // TURN_PENDING now drives the "AI is analyzing" indicator — it does NOT
        // block the agent's own message from appearing (that's optimistic above).
        dispatch({ type: 'TURN_PENDING' })

        // Simulator turns run the full pipeline plus the simulator LLM call, so
        // they get the longer 120s timeout (aborted via AbortController in
        // api.ts). On timeout TURN_ERROR fires and the input re-enables.
        try {
          const res = await conversationTurn(
            {
              session_id: state.sessionId,
              mode: state.sessionMode ?? 'Simulator',
              product_context: state.productContext,
              scenario: state.scenario,
              persona: state.persona,
              user_message: trimmed,
              turn_index: state.turnCount,
            },
            SIMULATOR_TURN_TIMEOUT_MS,
          )
          if (!isCurrent(sid)) return // session ended or switched while waiting

          const customerSim = res.customer_simulation ?? {}
          const customerMessage = customerSim.customer_message ?? ''
          // res.turn_index is the AGENT's turn (N); the simulated customer
          // reply is N + 1 and is reported in customer_simulation.turn_index.
          const customerTurnIndex =
            customerSim.turn_index ?? state.turnCount + 1

          dispatch({
            type: 'TURN_SUCCESS',
payload: {
              agentMessage: trimmed,
              agentMessageTempId: tempId,
              customerMessage,
              customerTurnIndex,
              intentSentiment: res.intent_sentiment ?? null,
              knowledge: res.knowledge ?? null,
              coaching: mapCoaching(res.coaching),
              escalation: mapEscalation(res.escalation),
              frustrationLevel: customerSim.internal_frustration_level ?? null,
            },
          })
        } catch (err) {
          if (!isCurrent(sid)) return
          const msg = err instanceof Error ? err.message : 'Conversation turn failed'
          if (await resyncAfterError(sid, attemptedTurn)) {
            dispatch({ type: 'TURN_ERROR', message: `${msg}. The conversation was re-synced from the server.` })
            throw new Error(msg)
          }
          dispatch({ type: 'TURN_ERROR', message: msg, failedTempId: tempId })
          // Re-throw so the page can optionally surface it; context also holds turnStatus "error".
          throw new Error(msg)
        }
      },

      // ── submitManualMessage: Manual mode — one pasted REAL customer
      // message = one turn. Reuses conversationTurn() with mode="Manual";
      // the backend persists this text as role="customer" (not "agent")
      // and runs the same coaching pipeline on it. ──
      async submitManualMessage(customerMessage: string) {
        if (!state.isSessionActive || !state.sessionId) {
          console.warn('[SessionContext] submitManualMessage ignored — no active session')
          return
        }

        const trimmed = customerMessage.trim()
        if (!trimmed) {
          console.warn('[SessionContext] submitManualMessage ignored — empty message')
          return
        }

        const sid = state.sessionId
        const attemptedTurn = state.turnCount
        dispatch({ type: 'TURN_PENDING' })

        try {
          // Same full pipeline as a Simulator turn, so the same (longer) timeout (F5).
          const res = await conversationTurn(
            {
              session_id: sid,
              mode: 'Manual',
              product_context: state.productContext,
              scenario: state.scenario,
              persona: state.persona,
              user_message: trimmed,
              turn_index: attemptedTurn,
            },
            SIMULATOR_TURN_TIMEOUT_MS,
          )
          if (!isCurrent(sid)) return

          const customerSim = res.customer_simulation ?? {}
          const turnIndex = res.turn_index ?? customerSim.turn_index ?? state.turnCount

          dispatch({
            type: 'MANUAL_TURN_SUCCESS',
            payload: {
              customerMessage: customerSim.customer_message || trimmed,
              turnIndex,
              intentSentiment: res.intent_sentiment ?? null,
              knowledge: res.knowledge ?? null,
              coaching: mapCoaching(res.coaching),
              escalation: mapEscalation(res.escalation),
              frustrationLevel: customerSim.internal_frustration_level ?? null,
            },
          })
        } catch (err) {
          if (!isCurrent(sid)) return
          const msg = err instanceof Error ? err.message : 'Manual turn failed'
          const resynced = await resyncAfterError(sid, attemptedTurn)
          dispatch({
            type: 'TURN_ERROR',
            message: resynced ? `${msg}. The conversation was re-synced from the server.` : msg,
          })
          throw new Error(msg)
        }
      },

      // ── uploadReplayTranscript: Replay mode — parse + store a transcript
      // against the active session, resetting the step position to 0. ──
      async uploadReplayTranscript(file: File) {
        if (!state.sessionId) {
          console.warn('[SessionContext] uploadReplayTranscript ignored — no active session')
          return
        }
        try {
          const res = await apiUploadReplayTranscript(state.sessionId, file)
          dispatch({ type: 'REPLAY_LOADED', total: res.total_turns, reset: true })
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Failed to upload transcript'
          dispatch({ type: 'REPLAY_ERROR', message: msg })
          throw new Error(msg)
        }
      },

      // ── advanceReplay: Replay mode — step to the next line in the
      // uploaded transcript. Customer lines run the full coaching pipeline;
      // agent lines are just replayed as context. ──
      async advanceReplay() {
        if (!state.sessionId) {
          console.warn('[SessionContext] advanceReplay ignored — no active session')
          return
        }

        const sid = state.sessionId
        dispatch({ type: 'TURN_PENDING' })

        try {
          const res = await replayNext(sid)
          if (!isCurrent(sid)) return

          dispatch({
            type: 'REPLAY_STEP_SUCCESS',
            payload: {
              role: res.role ?? 'customer',
              content: res.content ?? '',
              turnIndex: res.turn_index,
              position: res.position,
              total: res.total_turns,
              intentSentiment: res.intent_sentiment ?? null,
              knowledge: res.knowledge ?? null,
              coaching: mapCoaching(res.coaching),
              escalation: mapEscalation(res.escalation),
              frustrationLevel: res.customer_simulation?.internal_frustration_level ?? null,
            },
          })
        } catch (err) {
          if (!isCurrent(sid)) return
          const msg = err instanceof Error ? err.message : 'Failed to advance replay'
          // The server may have processed (and advanced past) the line even though
          // the client gave up waiting: reload so no line is silently skipped (F5).
          try {
            await loadSession(sid)
          } catch {
            /* keep the error */
          }
          dispatch({ type: 'REPLAY_ERROR', message: msg })
          throw new Error(msg)
        }
      },

      // ── endSession: reset ALL context state ──
      endSession() {
        storeActiveSession(null)
        dispatch({ type: 'SESSION_ENDED' })
      },

      loadExistingSession: loadSession,
    }
  }, [state, loadSession])

  // Restore the active session after a page refresh (once per mount).
  const restoredRef = useRef(false)
  useEffect(() => {
    if (restoredRef.current) return
    restoredRef.current = true
    const linked = new URLSearchParams(window.location.search).get('session')
    const saved = linked || readActiveSession()
    if (!saved || state.sessionId) return
    dispatch({ type: 'RESTORE_START' })
    value
      .loadExistingSession(saved)
      .catch((err) => {
        console.warn('[SessionContext] Could not restore session', saved, err)
        // Forget the pointer only if the session is really gone (F11).
        if (isHttpStatus(err, 404)) storeActiveSession(null)
      })
      .finally(() => dispatch({ type: 'RESTORE_DONE' }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

// ─── useSession hook ──────────────────────────────────────────────

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext)
  if (!ctx) {
    throw new Error('useSession must be used within a <SessionProvider>')
  }
  return ctx
}