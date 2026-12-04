import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertOctagon,
  AlertTriangle,
  BookOpen,
  Check,
  ChevronRight,
  ClipboardCopy,
  FileUp,
  Lightbulb,
  MessagesSquare,
  PlusCircle,
  Send,
  ShieldAlert,
  Sparkles,
  User,
  X,
} from 'lucide-react'
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  Meter,
  Skeleton,
  Textarea,
  cn,
  IconChip,
  meterTone,
  toneColor,
  type Tone,
  useToast,
} from '../components/ui'
import { useSession, type ChatMessage } from '../context/SessionContext'
import { explainKnowledge } from '../services/api'
import { useDomain } from '../context/DomainContext'
import { emotionTone, formatINR, formatTime, humanize, riskTone } from '../lib/format'

export default function LiveConsole() {
  const s = useSession()
  const { domain } = useDomain()
  const navigate = useNavigate()
  const toast = useToast()
  const intentLabels = domain?.intent_labels

  const [draft, setDraft] = useState('')
  const [copied, setCopied] = useState(false)
  const [replayFile, setReplayFile] = useState<File | null>(null)
  const [replayUploading, setReplayUploading] = useState(false)
  const [dismissedTurn, setDismissedTurn] = useState<number | null>(null)
  // AI explanations for knowledge cards, fetched only when a card is expanded.
  const [explanations, setExplanations] = useState<Record<string, { loading: boolean; text?: string; ai?: boolean }>>({})

  const loadExplanation = (index: number) => {
    const kb = s.latestKnowledgeResults
    const turn = kb?.turn_index
    if (!s.sessionId || turn == null || !kb?.results?.[index]) return
    const key = `${s.sessionId}:${turn}:${index}`
    if (explanations[key]) return
    const cached = kb.results[index].why_relevant_llm
    if (cached) {
      setExplanations((e) => ({ ...e, [key]: { loading: false, text: cached, ai: true } }))
      return
    }
    setExplanations((e) => ({ ...e, [key]: { loading: true } }))
    explainKnowledge(s.sessionId, turn, index)
      .then((r) => setExplanations((e) => ({ ...e, [key]: { loading: false, text: r.why_relevant, ai: r.source === 'llm' } })))
      .catch(() => setExplanations((e) => ({ ...e, [key]: { loading: false } })))
  }
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const pending = s.turnStatus === 'pending'
  const mode = s.sessionMode

  // Deep link: /console?session=<id> opens that session (e.g. from a report).
  const [params, setParams] = useSearchParams()
  const linkedSession = params.get('session')
  useEffect(() => {
    if (!linkedSession || s.restoring || linkedSession === s.sessionId) return
    s.loadExistingSession(linkedSession)
      .catch((e) => toast.error('Could not open that session', e instanceof Error ? e.message : undefined))
      .finally(() => setParams({}, { replace: true }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedSession, s.restoring])

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [s.messages.length, pending])

  // Escalation banner: keyed by the latest real escalation entry so dismissing
  // hides only that alert; a new medium/high result shows again.
  const latestEntry = useMemo(
    () => [...s.escalationHistory].reverse().find((e) => !e.placeholder) ?? null,
    [s.escalationHistory],
  )
  const bannerLevel = latestEntry?.escalation.risk_level
  const showBanner =
    !!latestEntry && (bannerLevel === 'high' || bannerLevel === 'medium') && latestEntry.turnIndex !== dismissedTurn

  if (s.restoring) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-[60vh]" />
      </div>
    )
  }

  if (!s.isSessionActive) {
    return (
      <Card className="mx-auto mt-10 max-w-lg">
        <EmptyState
          illustration="chat"
          tone="primary"
          title="No active session"
          description="Start a ShopNest scenario to open the live console. Coaching, knowledge and escalation insights appear here on every turn."
          action={
            <Button icon={<PlusCircle className="h-4 w-4" aria-hidden />} onClick={() => navigate('/session')}>
              Start a session
            </Button>
          }
        />
      </Card>
    )
  }

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault()
    const text = draft.trim()
    if (!text || pending) return
    setDraft('')
    try {
      if (mode === 'Manual') await s.submitManualMessage(text)
      else await s.submitTurn(text)
    } catch {
      // Keep the text so it can be retried (Manual and Simulator). On retry the
      // failed bubble is replaced, never duplicated.
      setDraft((d) => d || text)
    }
  }

  const uploadReplay = async () => {
    if (!replayFile) return
    setReplayUploading(true)
    try {
      await s.uploadReplayTranscript(replayFile)
      toast.success('Transcript loaded', replayFile.name)
    } catch (e) {
      toast.error('Transcript upload failed', e instanceof Error ? e.message : undefined)
    } finally {
      setReplayUploading(false)
    }
  }

  const coaching = s.latestCoachingSuggestion
  const useReply = () => {
    if (!coaching?.suggested_response) return
    if (mode === 'Simulator') {
      setDraft(coaching.suggested_response)
      inputRef.current?.focus()
    } else {
      copyReply()
    }
  }
  const copyReply = async () => {
    if (!coaching?.suggested_response) return
    try {
      await navigator.clipboard.writeText(coaching.suggested_response)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      toast.error('Copy failed', 'Your browser blocked clipboard access.')
    }
  }

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
        <div className="hero-wash flex flex-wrap items-center gap-2 px-5 py-3 text-sm">
          <IconChip tone="primary" size="sm">
            <MessagesSquare className="h-3.5 w-3.5" />
          </IconChip>
          <h1 className="mr-2 text-lg font-semibold text-ink">Live console</h1>
          {s.productCategory && <Badge>{s.productCategory}</Badge>}
          {s.orderValue != null && <Badge>{formatINR(s.orderValue)}</Badge>}
          {s.paymentMethod && <Badge>{s.paymentMethod}</Badge>}
          {s.persona && <Badge tone="accent" icon={<User className="h-3 w-3" aria-hidden />}>{s.persona}</Badge>}
          {!s.productCategory && s.productContext && (
            <span className="truncate text-ink-muted" title={s.productContext}>
              {s.productContext}
            </span>
          )}
        </div>
        <div className="grid grid-cols-3 divide-x divide-line border-t border-line">
          <SignalCell
            tone={s.latestIntentSentiment?.intent === 'out_of_scope' ? 'neutral' : 'blue'}
            label="Intent"
            value={s.latestIntentSentiment ? humanize(s.latestIntentSentiment.intent, intentLabels) : '—'}
          />
          <SignalCell
            tone={s.latestIntentSentiment ? meterTone(s.latestIntentSentiment.frustration_score) : 'neutral'}
            label="Sentiment"
            value={
              s.latestIntentSentiment
                ? `${humanize(s.latestIntentSentiment.emotion)} · ${s.latestIntentSentiment.frustration_score}/100`
                : '—'
            }
          />
          <SignalCell
            tone={s.latestEscalation ? riskTone(s.latestEscalation.risk_level) : 'neutral'}
            label="Escalation risk"
            value={s.latestEscalation ? `${humanize(s.latestEscalation.risk_level)} · ${s.latestEscalation.escalation_risk}/100` : '—'}
          />
        </div>
      </div>

      {showBanner && latestEntry && (
        <div
          role="alert"
          className={cn(
            'flex items-start gap-3 rounded-xl border p-4',
            bannerLevel === 'high' ? 'border-danger/40 bg-danger-soft' : 'border-warning/40 bg-warning-soft',
          )}
        >
          {bannerLevel === 'high' ? (
            <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-danger-text" aria-hidden />
          ) : (
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning-text" aria-hidden />
          )}
          <div className={cn('min-w-0 flex-1 text-sm', bannerLevel === 'high' ? 'text-danger-text' : 'text-warning-text')}>
            <p className="font-semibold">
              {bannerLevel === 'high' ? 'Escalation recommended' : 'Escalation risk rising'} · risk{' '}
              {latestEntry.escalation.escalation_risk}/100
              {latestEntry.escalation.recommended_tier && ` · route to ${latestEntry.escalation.recommended_tier}`}
            </p>
            {latestEntry.escalation.recommended_action && <p className="mt-0.5">{latestEntry.escalation.recommended_action}</p>}
            {!!latestEntry.escalation.triggers?.length && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {latestEntry.escalation.triggers.map((t) => (
                  <Badge key={t} tone={bannerLevel === 'high' ? 'danger' : 'warning'}>
                    {t}
                  </Badge>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setDismissedTurn(latestEntry.turnIndex)}
            aria-label="Dismiss escalation alert"
            className="rounded-md p-1 opacity-70 hover:opacity-100"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* ── Chat ── */}
        <Card className="flex h-[calc(100vh-15rem)] min-h-[520px] flex-col">
          <div className="flex items-center justify-between border-b border-line px-5 py-3">
            <div className="flex items-center gap-2">
              <MessagesSquare className="h-4 w-4 text-ink-subtle" aria-hidden />
              <h2 className="text-sm font-semibold text-ink">Conversation</h2>
            </div>
            <span className="text-xs text-ink-subtle">
              {mode === 'Replay'
                ? `Line ${Math.min(s.replayPosition, s.replayTotal)} of ${s.replayTotal}`
                : `${s.messages.length} message${s.messages.length === 1 ? '' : 's'}`}
            </span>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-5 py-5" aria-live="polite">
            {s.messages.length === 0 && !pending ? (
              <EmptyState
                illustration={mode === 'Replay' ? 'docs' : 'chat'}
                tone="primary"
                title={mode === 'Manual' ? 'Paste the first customer message' : mode === 'Replay' ? 'Upload a transcript to begin' : 'Waiting for the customer'}
                description={
                  mode === 'Manual'
                    ? 'Copy a message from your live chat tool and paste it below. Clario analyses it instantly.'
                    : mode === 'Replay'
                      ? 'Use a .txt file with one "Customer:" or "Agent:" line per message. Samples live in knowledge_base/ecommerce/sample_transcripts.'
                      : 'The simulated shopper will open the conversation.'
                }
              />
            ) : (
              s.messages.map((m, i) => <Bubble key={m.tempId ?? `${m.role}-${m.turnIndex}-${i}`} m={m} intentLabels={intentLabels} self={mode === 'Simulator'} />)
            )}
            {pending && (
              <div className="flex items-center gap-3" aria-label="Analysing">
                <Skeleton className="h-9 w-9 rounded-full" />
                <div className="space-y-2">
                  <Skeleton className="h-3 w-48" />
                  <Skeleton className="h-3 w-32" />
                </div>
                <span className="text-xs text-ink-subtle">Analysing…</span>
              </div>
            )}
          </div>

          {s.turnStatus === 'error' && s.lastError && (
            <div className="px-5 pb-2">
              <ErrorState title="That turn could not be processed" message={s.lastError} />
            </div>
          )}

          <div className="sticky bottom-0 rounded-b-xl border-t border-line bg-surface-muted/60 p-4 backdrop-blur">
            {mode === 'Replay' ? (
              s.replayTotal === 0 ? (
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-line-strong px-3 py-2.5 text-sm text-ink-muted hover:bg-surface-muted">
                    <FileUp className="h-4 w-4 shrink-0" aria-hidden />
                    <span className="truncate">{replayFile ? replayFile.name : 'Choose a transcript (.txt)'}</span>
                    <input
                      type="file"
                      accept=".txt"
                      className="sr-only"
                      onChange={(e) => setReplayFile(e.target.files?.[0] ?? null)}
                    />
                  </label>
                  <Button onClick={uploadReplay} loading={replayUploading} disabled={!replayFile}>
                    Load transcript
                  </Button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <Meter
                    className="flex-1"
                    value={(s.replayPosition / Math.max(1, s.replayTotal)) * 100}
                    label={s.replayDone ? 'Transcript complete' : `Line ${s.replayPosition} of ${s.replayTotal}`}
                    tone="primary"
                    showValue={false}
                  />
                  <Button
                    onClick={() => s.advanceReplay().catch(() => undefined)}
                    loading={pending}
                    disabled={s.replayDone}
                    icon={!pending ? <ChevronRight className="h-4 w-4" aria-hidden /> : undefined}
                  >
                    {s.replayDone ? 'Done' : 'Next line'}
                  </Button>
                </div>
              )
            ) : (
              <form onSubmit={send} className="flex items-end gap-3">
                <Textarea
                  ref={inputRef}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      send()
                    }
                  }}
                  rows={2}
                  aria-label={mode === 'Manual' ? 'Customer message' : 'Your reply to the customer'}
                  placeholder={mode === 'Manual' ? 'Paste the customer message…' : 'Type your reply to the customer… (Enter to send)'}
                  wrapClassName="flex-1"
                  className="max-h-40 min-h-[44px] !resize-none"
                  disabled={pending}
                />
                <Button type="submit" loading={pending} disabled={!draft.trim()} icon={!pending ? <Send className="h-4 w-4" aria-hidden /> : undefined}>
                  {mode === 'Manual' ? 'Analyse' : 'Send'}
                </Button>
              </form>
            )}
          </div>
        </Card>

        {/* ── Insights: same height as the chat, scrolls on its own ── */}
        <div className="space-y-4 xl:h-[calc(100vh-15rem)] xl:min-h-[520px] xl:overflow-y-auto xl:pr-1 [scrollbar-gutter:stable] [scrollbar-width:thin]">
          <Card stripe="blue">
            <CardHeader title="Customer signals" tone="blue" icon={<Sparkles className="h-4 w-4" aria-hidden />} />
            <div className="space-y-4 p-5">
              {pending && !s.latestIntentSentiment ? (
                <Skeleton className="h-16" />
              ) : s.latestIntentSentiment ? (
                <>
                  <div className="flex flex-wrap gap-2">
                    <Badge tone={s.latestIntentSentiment.intent === 'out_of_scope' ? 'neutral' : 'blue'}>
                      {humanize(s.latestIntentSentiment.intent, intentLabels)}
                    </Badge>
                    <Badge tone={emotionTone(s.latestIntentSentiment.emotion)}>{humanize(s.latestIntentSentiment.emotion)}</Badge>
                    {s.latestIntentSentiment.satisfaction_trend && (
                      <Badge>Trend: {s.latestIntentSentiment.satisfaction_trend}</Badge>
                    )}
                  </div>
                  <Meter value={s.latestIntentSentiment.frustration_score} label="Frustration" />
                  {s.latestEscalation && (
                    <Meter
                      value={s.latestEscalation.escalation_risk}
                      label={`Escalation risk · ${s.latestEscalation.risk_level}`}
                      tone={riskTone(s.latestEscalation.risk_level)}
                    />
                  )}
                </>
              ) : (
                <p className="text-sm text-ink-subtle">Signals appear after the first analysed customer message.</p>
              )}
            </div>
          </Card>

          <Card stripe="green">
            <CardHeader
              title="Suggested reply"
              tone="green"
              icon={<Lightbulb className="h-4 w-4" aria-hidden />}
              action={
                coaching?.source === 'rule' && coaching.suggested_response ? (
                  <Badge tone="neutral">Quick reply (no AI)</Badge>
                ) : coaching?.confidence != null && coaching.suggested_response ? (
                  <Badge tone="green">{Math.round(coaching.confidence * 100)}% confident</Badge>
                ) : undefined
              }
            />
            <div className="space-y-3 p-5">
              {pending ? (
                <div className="space-y-2">
                  <Skeleton className="h-3" />
                  <Skeleton className="h-3" />
                  <Skeleton className="h-3 w-2/3" />
                </div>
              ) : coaching?.suggested_response ? (
                <>
                  <p className="whitespace-pre-wrap rounded-lg border border-green/25 bg-green-soft/50 p-3 text-sm leading-relaxed text-ink">
                    {coaching.suggested_response}
                  </p>
                  <div className="flex gap-2">
                    {mode === 'Simulator' && (
                      <Button size="sm" onClick={useReply}>
                        Use this reply
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={copyReply}
                      icon={copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <ClipboardCopy className="h-3.5 w-3.5" aria-hidden />}
                    >
                      {copied ? 'Copied' : 'Copy'}
                    </Button>
                  </div>
                  {coaching.tone_feedback && <p className="text-xs text-ink-muted">{coaching.tone_feedback}</p>}
                  {!!coaching.policy_references?.length && (
                    <div>
                      <p className="mb-1 text-xs font-semibold text-ink-subtle">Policy used</p>
                      <ul className="space-y-1 text-xs text-ink-muted">
                        {coaching.policy_references.map((r) => (
                          <li key={r} className="flex gap-1.5">
                            <Check className="mt-0.5 h-3 w-3 shrink-0 text-success" aria-hidden />
                            {r}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {coaching.knowledge_gap && (
                    <div className="rounded-lg border border-warning/30 bg-warning-soft p-2.5 text-xs text-warning-text">
                      <span className="font-semibold">Verify before quoting:</span> {coaching.knowledge_gap}
                    </div>
                  )}
                  {!!coaching.coaching_tips.length && (
                    <ul className="list-disc space-y-1 pl-4 text-xs text-ink-muted">
                      {coaching.coaching_tips.map((t) => (
                        <li key={t}>{t}</li>
                      ))}
                    </ul>
                  )}
                </>
              ) : (
                <p className="text-sm text-ink-subtle">A ready-to-send, policy-grounded reply appears here each turn.</p>
              )}
            </div>
          </Card>

          <Card stripe="blue">
            <CardHeader title="Knowledge" tone="blue" icon={<BookOpen className="h-4 w-4" aria-hidden />} />
            <div className="space-y-3 p-5">
              {pending ? (
                <Skeleton className="h-20" />
              ) : s.latestKnowledgeResults?.results?.length ? (
                s.latestKnowledgeResults.results.map((r, i) => {
                  const ex = explanations[`${s.sessionId}:${s.latestKnowledgeResults?.turn_index}:${i}`]
                  return (
                  <details
                    key={i}
                    className="group rounded-lg border border-line p-3"
                    onToggle={(e) => {
                      if ((e.currentTarget as HTMLDetailsElement).open) loadExplanation(i)
                    }}
                  >
                    <summary className="flex cursor-pointer list-none items-start justify-between gap-2">
                      <span className="min-w-0">
                        <span className="block truncate font-mono text-xs text-blue-text">{r.source_document}</span>
                        <span className="mt-1 block text-xs text-ink-muted">{r.why_relevant}</span>
                      </span>
                      <Badge tone="blue">{Math.round(r.relevance_score * 100)}%</Badge>
                    </summary>
                    {ex?.loading ? (
                      <p className="mt-2 border-t border-line pt-2 text-xs text-ink-subtle">Explaining why this helps…</p>
                    ) : ex?.text && ex.ai ? (
                      <p className="mt-2 border-t border-line pt-2 text-xs text-ink">
                        <span className="font-semibold">Why this helps (AI):</span> {ex.text}
                      </p>
                    ) : null}
                    <p className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap border-t border-line pt-2 text-xs text-ink-muted">
                      {r.chunk_text}
                    </p>
                  </details>
                  )
                })
              ) : (
                <p className="text-sm text-ink-subtle">
                  {s.latestKnowledgeResults?.note
                    ? humanize(s.latestKnowledgeResults.note)
                    : 'Relevant ShopNest policy excerpts appear here.'}
                </p>
              )}
            </div>
          </Card>

          {s.latestEscalation?.reasoning?.length ? (
            <Card stripe={riskTone(s.latestEscalation.risk_level)}>
              <CardHeader
                title="Escalation reasoning"
                tone={riskTone(s.latestEscalation.risk_level)}
                icon={<ShieldAlert className="h-4 w-4" aria-hidden />}
              />
              <ul className="list-disc space-y-1 p-5 pl-9 text-sm text-ink-muted">
                {s.latestEscalation.reasoning.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function SignalCell({ tone, label, value }: { tone: Tone; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 px-5 py-2.5" style={{ boxShadow: `inset 0 3px 0 ${toneColor(tone)}` }}>
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-subtle">{label}</p>
        <p className="truncate text-sm font-medium text-ink">{value}</p>
      </div>
    </div>
  )
}

const Bubble = React.memo(function Bubble({ m, intentLabels, self }: { m: ChatMessage; intentLabels?: Record<string, string>; self: boolean }) {
  const isAgent = m.role === 'agent'
  return (
    <div className={cn('flex gap-3', isAgent && 'flex-row-reverse')}>
      <span
        className={cn(
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
          isAgent ? 'bg-primary text-primary-fg' : 'border border-line-strong bg-surface text-ink-muted',
        )}
        aria-hidden
      >
        {isAgent ? (self ? 'You' : 'A') : 'C'}
      </span>
      <div className={cn('max-w-[78%]', isAgent && 'items-end text-right')}>
        <div
          className={cn(
            'inline-block whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-left text-sm leading-relaxed',
            isAgent
              ? 'rounded-tr-sm border border-primary/25 bg-primary-soft text-ink'
              : 'rounded-tl-sm border border-line bg-surface-muted text-ink',
            m.optimistic && 'opacity-70',
            m.sendFailed && 'ring-2 ring-danger',
          )}
        >
          {m.content}
        </div>
        <div className={cn('mt-1 flex items-center gap-2 text-[11px] text-ink-subtle', isAgent && 'justify-end')}>
          <span>{isAgent ? 'Agent' : 'Customer'}</span>
          {m.createdAt && <span>· {formatTime(m.createdAt)}</span>}
          {m.sendFailed && <span className="text-danger-text">· failed to send</span>}
          {!isAgent && m.intentSentiment?.intent && <span>· {humanize(m.intentSentiment.intent, intentLabels)}</span>}
        </div>
      </div>
    </div>
  )
})
