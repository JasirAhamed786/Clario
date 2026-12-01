import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Lightbulb, MessagesSquare, RefreshCw } from 'lucide-react'
import { Badge, Button, Card, EmptyState, ErrorState, PageHeader, Skeleton } from '../components/ui'
import { useSession } from '../context/SessionContext'
import { useDomain } from '../context/DomainContext'
import { getCoachingFeed, type CoachingFeedItem } from '../services/api'
import { humanize, shortId } from '../lib/format'

/** Timeline of every coaching suggestion in the active session, newest first. */
export default function CoachingFeed() {
  const s = useSession()
  const { domain } = useDomain()
  const navigate = useNavigate()
  const [items, setItems] = useState<CoachingFeedItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Only the latest session's response may land (a slow response for a previous
  // session must not render under the new session's header).
  const currentSession = useRef(s.sessionId)
  currentSession.current = s.sessionId
  useEffect(() => {
    setItems(null)
    setError(null)
  }, [s.sessionId])

  const load = useCallback(() => {
    const sid = s.sessionId
    if (!sid) return
    setError(null)
    getCoachingFeed(sid)
      .then((r) => {
        if (currentSession.current === sid) setItems(r.items)
      })
      .catch((e) => {
        if (currentSession.current === sid) setError(e instanceof Error ? e.message : 'Could not load coaching')
      })
  }, [s.sessionId])

  // Reload whenever a new turn completes.
  useEffect(load, [load, s.turnCount, s.replayPosition])

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Lightbulb className="h-5 w-5" />}
        tone="green"
        eyebrow="Workspace"
        title="Coaching timeline"
        description={
          s.sessionId
            ? `Every suggestion for session ${shortId(s.sessionId)}, newest first.`
            : 'Suggestions for the active session appear here.'
        }
        actions={
          s.sessionId ? (
            <Button variant="secondary" icon={<RefreshCw className="h-4 w-4" aria-hidden />} onClick={load}>
              Refresh
            </Button>
          ) : undefined
        }
      />

      {!s.sessionId ? (
        <Card>
          <EmptyState
            illustration="bulb"
            tone="green"
            title="No active session"
            description="Start or load a session to see its coaching timeline."
            action={<Button onClick={() => navigate('/session')}>Start a session</Button>}
          />
        </Card>
      ) : error ? (
        <ErrorState title="Could not load the coaching timeline" message={error} onRetry={load} />
      ) : !items ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            illustration="chat"
            tone="green"
            title="No coaching yet"
            description="Coaching is generated after each analysed customer message."
            action={<Button onClick={() => navigate('/console')}>Open console</Button>}
          />
        </Card>
      ) : (
        <ol className="relative space-y-4 border-l border-line pl-6">
          {items.map((it) => (
            <li key={it.turn_index} className="relative">
              <span className="absolute -left-[31px] top-5 h-3 w-3 rounded-full border-2 border-surface bg-green" aria-hidden />
              <Card as="article" stripe="green" className="p-5">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-ink-subtle">Turn {it.turn_index}</span>
                  {it.intent && (
                    <Badge tone={it.intent === 'out_of_scope' ? 'neutral' : 'primary'}>{humanize(it.intent, domain?.intent_labels)}</Badge>
                  )}
                  {it.coaching?.source === 'rule' ? (
                    <Badge tone="neutral">Quick reply (no AI)</Badge>
                  ) : (
                    it.coaching?.confidence != null && <Badge tone="accent">{Math.round(it.coaching.confidence * 100)}% confident</Badge>
                  )}
                </div>
                <p className="text-sm text-ink-muted">
                  <span className="font-medium text-ink">Customer:</span> {it.customer_message}
                </p>
                {it.coaching?.suggested_response && (
                  <p className="mt-3 rounded-lg border border-green/25 bg-green-soft/60 p-3 text-sm leading-relaxed text-ink">{it.coaching.suggested_response}</p>
                )}
                {it.coaching?.knowledge_gap && (
                  <p className="mt-2 text-xs text-warning-text">Knowledge gap: {it.coaching.knowledge_gap}</p>
                )}
                {!!(it.coaching?.communication_tips ?? it.coaching?.coaching_tips)?.length && (
                  <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-ink-muted">
                    {(it.coaching?.communication_tips ?? it.coaching?.coaching_tips ?? []).map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                )}
              </Card>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
