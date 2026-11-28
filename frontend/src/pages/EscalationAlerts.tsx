import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react'
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, Meter, PageHeader, Skeleton, Tabs } from '../components/ui'
import { useSession } from '../context/SessionContext'
import { useDomain } from '../context/DomainContext'
import { getEscalationAlerts, type EscalationAlertItem } from '../services/api'
import { formatDate, riskTone, shortId } from '../lib/format'

type View = 'session' | 'all'

export default function EscalationAlerts() {
  const s = useSession()
  const { domain } = useDomain()
  const [view, setView] = useState<View>(s.sessionId ? 'session' : 'all')
  const [alerts, setAlerts] = useState<EscalationAlertItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Active-session queue, newest first (placeholders excluded).
  const queue = useMemo(() => [...s.escalationHistory].filter((e) => !e.placeholder).reverse(), [s.escalationHistory])

  const loadAll = useCallback(() => {
    setError(null)
    setAlerts(null)
    getEscalationAlerts('medium')
      .then((r) => setAlerts(r.alerts))
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load alerts'))
  }, [])
  useEffect(() => {
    if (view === 'all') loadAll()
  }, [view, loadAll])

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<ShieldAlert className="h-5 w-5" />}
        tone="amber"
        eyebrow="Workspace"
        title="Escalations"
        description="Risk is scored 0–100 on every customer turn: 75+ is high, 45+ is medium. Mandatory ShopNest triggers always score high."
        actions={
          <>
            <Tabs
              label="Escalation view"
              value={view}
              onChange={setView}
              tabs={[
                { value: 'session', label: 'Active session' },
                { value: 'all', label: 'All sessions' },
              ]}
            />
            {view === 'all' && (
              <Button variant="secondary" icon={<RefreshCw className="h-4 w-4" aria-hidden />} onClick={loadAll}>
                Refresh
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          {view === 'session' ? (
            !s.sessionId ? (
              <Card>
                <EmptyState
                  illustration="shield"
                  tone="amber"
                  title="No active session"
                  description="Review alerts raised across every session instead."
                  action={<Button variant="tinted" onClick={() => setView('all')}>Show all sessions</Button>}
                />
              </Card>
            ) : queue.length === 0 ? (
              <Card>
                <EmptyState
                  illustration="shield"
                  tone="green"
                  title="No escalation signals yet"
                  description="Each analysed customer turn adds an entry here."
                />
              </Card>
            ) : (
              <ol className="relative space-y-4 border-l border-line pl-6">
                {queue.map((e) => (
                  <li key={`${e.turnIndex}-${e.timestamp}`} className="relative">
                    <Dot level={e.escalation.risk_level} />
                    <Card as="article" stripe={riskTone(e.escalation.risk_level)} className="p-5">
                      <div className="mb-3 flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-ink-subtle">Turn {e.turnIndex}</span>
                        <Badge tone={riskTone(e.escalation.risk_level)}>{e.escalation.risk_level} risk</Badge>
                        {e.escalation.recommended_tier && <Badge>{e.escalation.recommended_tier}</Badge>}
                        <span className="ml-auto text-xs text-ink-subtle">{formatDate(e.timestamp)}</span>
                      </div>
                      <Meter value={e.escalation.escalation_risk} label="Escalation risk" tone={riskTone(e.escalation.risk_level)} />
                      {!!e.escalation.triggers?.length && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {e.escalation.triggers.map((t) => (
                            <Badge key={t} tone="danger">
                              {t}
                            </Badge>
                          ))}
                        </div>
                      )}
                      {!!e.escalation.reasoning.length && (
                        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink-muted">
                          {e.escalation.reasoning.map((r) => (
                            <li key={r}>{r}</li>
                          ))}
                        </ul>
                      )}
                      {e.escalation.recommended_action && (
                        <p className="mt-3 text-sm text-ink">
                          <span className="font-medium">Next step:</span> {e.escalation.recommended_action}
                        </p>
                      )}
                    </Card>
                  </li>
                ))}
              </ol>
            )
          ) : error ? (
            <ErrorState title="Could not load alerts" message={error} onRetry={loadAll} />
          ) : !alerts ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-24" />
              ))}
            </div>
          ) : alerts.length === 0 ? (
            <Card>
              <EmptyState illustration="shield" tone="green" title="No medium or high alerts" description="Every analysed turn is currently low risk." />
            </Card>
          ) : (
            <ol className="relative space-y-4 border-l border-line pl-6">
              {alerts.map((a) => (
                <li key={`${a.session_id}-${a.turn_index}`} className="relative">
                  <Dot level={a.risk} />
                  <Card as="article" stripe={riskTone(a.risk)} className="p-5">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-xs">{shortId(a.session_id)}</code>
                      <span className="font-mono text-xs text-ink-subtle">Turn {a.turn_index}</span>
                      <Badge tone={riskTone(a.risk)}>
                        {a.risk} · {Math.round(a.score)}
                      </Badge>
                      {a.recommended_tier && <Badge>{a.recommended_tier}</Badge>}
                    </div>
                    <p className="text-sm text-ink-muted">“{a.customer_message}”</p>
                    {a.recommended_action && <p className="mt-2 text-sm text-ink">{a.recommended_action}</p>}
                  </Card>
                </li>
              ))}
            </ol>
          )}
        </div>

        <Card className="h-fit">
          <CardHeader icon={<ShieldAlert className="h-4 w-4" aria-hidden />} tone="red" title="ShopNest escalation matrix" />
          <div className="space-y-4 p-5">
            {domain ? (
              <>
                <ol className="space-y-2">
                  {domain.company_profile.escalation_matrix.map((m, i) => (
                    <li key={m.level} className="flex items-start gap-3">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-soft font-mono text-xs text-primary-text">
                        {i + 1}
                      </span>
                      <div className="text-sm">
                        <p className="font-medium text-ink">{m.level}</p>
                        <p className="text-xs text-ink-muted">
                          {m.owner} · {m.sla}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
                <div>
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-subtle">Mandatory triggers</p>
                  <ul className="list-disc space-y-1 pl-5 text-sm text-ink-muted">
                    {domain.company_profile.mandatory_escalation_triggers.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                </div>
              </>
            ) : (
              <Skeleton className="h-40" />
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}

function Dot({ level }: { level?: string }) {
  const color = level === 'high' ? 'bg-danger' : level === 'medium' ? 'bg-warning' : 'bg-success'
  return <span className={`absolute -left-[31px] top-5 h-3 w-3 rounded-full border-2 border-surface ${color}`} aria-hidden />
}
