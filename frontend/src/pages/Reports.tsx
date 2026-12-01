import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Activity, BookX, ClipboardList, FileText, Lightbulb, RefreshCw, ShieldAlert } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from 'recharts'
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, Meter, PageHeader, Skeleton, cn, toneColor, type Tone } from '../components/ui'
import { getReports, type ReportDoc } from '../services/api'
import { formatDate, humanize, scoreTone, shortId } from '../lib/format'

const asList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()) : [])

export default function Reports() {
  const [params, setParams] = useSearchParams()
  const [reports, setReports] = useState<ReportDoc[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    setError(null)
    setReports(null)
    getReports()
      .then((r) => setReports(r.reports ?? []))
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load reports'))
  }, [])
  useEffect(load, [load])

  const selectedId = params.get('session')
  const requested = useMemo(() => reports?.find((r) => r.session_id === selectedId) ?? null, [reports, selectedId])
  const missingRequested = !!selectedId && !!reports && !requested
  const selected = requested ?? reports?.[0] ?? null

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<FileText className="h-5 w-5" />}
        tone="teal"
        eyebrow="Insights"
        title="QA reports"
        description="Post-interaction reviews scored against the ShopNest QA rubric: policy accuracy, empathy, resolution, first-contact resolution and escalation handling."
        actions={
          <Button
            variant="secondary"
            icon={<RefreshCw className="h-4 w-4" aria-hidden />}
            onClick={load}
            loading={reports === null && !error}
          >
            Refresh
          </Button>
        }
      />

      {missingRequested && (
        <p className="rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-warning-text">
          No report exists yet for session {selectedId?.slice(0, 8)}. Showing the most recent report instead.
        </p>
      )}

      {error ? (
        <ErrorState title="Could not load reports" message={error} onRetry={load} />
      ) : !reports ? (
        <div className="grid gap-6 xl:grid-cols-[340px_1fr]">
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-20" />
            ))}
          </div>
          <Skeleton className="h-96" />
        </div>
      ) : reports.length === 0 ? (
        <Card>
          <EmptyState
            illustration="report"
            tone="teal"
            title="No reports yet"
            description="End a session with “Generate report & end” to create its QA review."
          />
        </Card>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[340px_1fr]">
          <ul className="space-y-2" aria-label="Reports">
            {reports.map((r) => {
              const active = selected?.session_id === r.session_id
              const score = typeof r.resolution_quality_score === 'number' ? r.resolution_quality_score : null
              return (
                <li key={r.session_id}>
                  <button
                    type="button"
                    onClick={() => setParams({ session: r.session_id })}
                    aria-current={active || undefined}
                    className={cn(
                      'w-full rounded-xl border p-4 text-left transition-colors',
                      active ? 'border-primary bg-primary-soft' : 'border-line bg-surface hover:border-line-strong',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <code className="font-mono text-xs text-ink-subtle">{shortId(r.session_id)}</code>
                      {r.is_fallback || score == null ? (
                        <Badge>No score</Badge>
                      ) : (
                        <Badge tone={scoreTone(score)}>{score}/100</Badge>
                      )}
                    </div>
                    <p className="mt-1.5 line-clamp-1 text-sm font-medium text-ink">{r.scenario || 'Untitled scenario'}</p>
                    <p className="mt-0.5 text-xs text-ink-subtle">
                      {r.mode} · {formatDate(r.created_at)}
                    </p>
                  </button>
                </li>
              )
            })}
          </ul>
          {selected && <ReportDetail r={selected} />}
        </div>
      )}
    </div>
  )
}

function ScoreGauge({ score }: { score: number | null }) {
  const v = score ?? 0
  const r = 52
  const c = 2 * Math.PI * r
  const tone = scoreTone(score)
  const stroke = { success: 'stroke-success', warning: 'stroke-warning', danger: 'stroke-danger' }[tone as 'success'] ?? 'stroke-ink-subtle'
  return (
    <div className="relative h-32 w-32" role="img" aria-label={score == null ? 'No quality score' : `Quality score ${score} out of 100`}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r={r} className="fill-none stroke-surface-muted" strokeWidth="10" />
        <circle
          cx="60"
          cy="60"
          r={r}
          className={cn('fill-none transition-[stroke-dashoffset] duration-700', stroke)}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - (v / 100) * c}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display text-3xl font-semibold text-ink">{score ?? '—'}</span>
        <span className="text-xs text-ink-subtle">quality</span>
      </div>
    </div>
  )
}

function ReportDetail({ r }: { r: ReportDoc }) {
  const journey = (Array.isArray(r.sentiment_journey) ? r.sentiment_journey : [])
    .filter((p) => p && typeof p === 'object')
    .map((p, i) => ({ turn: p.turn ?? i + 1, score: typeof p.score === 'number' ? p.score : null, sentiment: p.customer_sentiment, summary: p.summary }))
  const score = typeof r.resolution_quality_score === 'number' && !r.is_fallback ? r.resolution_quality_score : null
  const rubric = r.rubric_scores && typeof r.rubric_scores === 'object' ? Object.entries(r.rubric_scores) : []

  return (
    <div className="space-y-6">
      {r.is_fallback && (
        <ErrorState title="AI summary unavailable" message="This report was generated without the LLM, so it has no score and is excluded from Analytics." />
      )}
      <Card>
        <div className="flex flex-wrap items-center gap-6 p-6">
          <ScoreGauge score={score} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap gap-2">
              <Badge tone="primary">{r.mode}</Badge>
              {r.persona && <Badge tone="accent">{r.persona}</Badge>}
              {r.total_turns != null && <Badge>{r.total_turns} customer turns</Badge>}
            </div>
            <h2 className="mt-2 text-lg font-semibold text-ink">{r.scenario || 'Untitled scenario'}</h2>
            {r.product_context && <p className="text-sm text-ink-subtle">{r.product_context}</p>}
            <p className="mt-3 text-sm leading-relaxed text-ink-muted">{r.interaction_summary || 'No summary available.'}</p>
          </div>
        </div>
        {rubric.length > 0 && (
          <div className="grid gap-4 border-t border-line p-6 sm:grid-cols-2 lg:grid-cols-3">
            {rubric.map(([k, v]) => (
              <Meter key={k} label={humanize(k)} value={Number(v)} tone={scoreTone(Number(v))} />
            ))}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader icon={<Activity className="h-4 w-4" />} tone="amber" title="Sentiment journey" description="Customer frustration per turn (lower is better)" />
        <div className="p-5">
          {journey.some((p) => p.score != null) ? (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={journey} margin={{ top: 8, right: 16, bottom: 0, left: -16 }}>
                  <CartesianGrid stroke="rgb(var(--c-line))" strokeDasharray="3 3" />
                  <XAxis dataKey="turn" tick={{ fill: 'rgb(var(--c-ink-subtle))', fontSize: 12 }} />
                  <YAxis domain={[0, 100]} tick={{ fill: 'rgb(var(--c-ink-subtle))', fontSize: 12 }} />
                  <RTooltip
                    contentStyle={{ background: 'rgb(var(--c-surface-raised))', border: '1px solid rgb(var(--c-line))', borderRadius: 8, fontSize: 12 }}
                    formatter={(v: number, _n, item) => [`${v}/100 · ${item.payload.sentiment ?? ''}`, 'Frustration']}
                    labelFormatter={(t) => `Turn ${t}`}
                  />
                  <Line type="monotone" dataKey="score" stroke={toneColor('amber')} strokeWidth={2.5} dot={{ r: 3 }} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState illustration="chart" tone="amber" title="No sentiment data" className="py-6" />
          )}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <ListCard tone="green" icon={<Lightbulb className="h-4 w-4" aria-hidden />} title="Recommendations" items={asList(r.coaching_recommendations)} empty="No recommendations" />
        <ListCard tone="amber" icon={<ShieldAlert className="h-4 w-4" aria-hidden />} title="Escalation triggers" items={asList(r.escalation_triggers)} empty="None detected" />
        <ListCard tone="blue" icon={<BookX className="h-4 w-4" aria-hidden />} title="Knowledge gaps" items={asList(r.knowledge_gaps)} empty="No gaps found" />
      </div>
    </div>
  )
}

function ListCard({ icon, title, items, empty, tone }: { icon: React.ReactNode; title: string; items: string[]; empty: string; tone: Tone }) {
  return (
    <Card stripe={tone}>
      <CardHeader icon={icon} tone={tone} title={title} />
      <div className="p-5">
        {items.length ? (
          <ul className="space-y-2 text-sm text-ink-muted">
            {items.map((t) => (
              <li key={t} className="flex gap-2">
                <ClipboardList className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-subtle" aria-hidden />
                {t}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-subtle">{empty}</p>
        )}
      </div>
    </Card>
  )
}
