import React, { useCallback, useEffect, useState } from 'react'
import { Activity, BarChart3, BookX, FileText, Gauge, MessagesSquare, RefreshCw, ShieldAlert, Target } from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as RTooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Button, Card, CardHeader, EmptyState, ErrorState, PageHeader, Skeleton, StatTile, toneColor, type Tone, type Trend } from '../components/ui'
import { chartColor } from '../lib/theme'
import { getAnalyticsDashboard, type AnalyticsData } from '../services/api'

const axis = { fill: 'rgb(var(--c-ink-subtle))', fontSize: 12 }
// Long category labels are truncated on the axis; the tooltip shows them in full.
const short = (n: number) => (v: string) => (typeof v === 'string' && v.length > n ? `${v.slice(0, n - 1)}…` : v)
const tooltipStyle = {
  background: 'rgb(var(--c-surface-raised))',
  border: '1px solid rgb(var(--c-line))',
  borderRadius: 8,
  fontSize: 12,
  color: 'rgb(var(--c-ink))',
}

export default function Analytics() {
  const [data, setData] = useState<AnalyticsData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(() => {
    setLoading(true)
    setError(null)
    getAnalyticsDashboard()
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load analytics'))
      .finally(() => setLoading(false))
  }, [])
  useEffect(load, [load])

  const sum = data?.summary
  const intents = Array.isArray(data?.intent_distribution) ? data!.intent_distribution : []
  const trend = (Array.isArray(data?.frustration_trend) ? data!.frustration_trend : []).map((t, i) => ({
    ...t,
    label: t.session_id || `#${i + 1}`,
  }))
  const triggers =
    data?.top_escalation_trigger_counts ?? (data?.top_escalation_triggers ?? []).map((t) => ({ trigger: t, count: 1 }))
  const gaps = Array.isArray(data?.identified_knowledge_gaps) ? data!.identified_knowledge_gaps : []

  // Quality trend: latest scored session vs the previous one.
  const scored = trend.filter((t) => typeof t.resolution_score === 'number')
  const qualityTrend: Trend | null =
    scored.length >= 2
      ? (() => {
          const d = (scored[scored.length - 1].resolution_score as number) - (scored[scored.length - 2].resolution_score as number)
          return { direction: d > 0 ? 'up' : d < 0 ? 'down' : 'flat', label: `${d > 0 ? '+' : ''}${Math.round(d)} vs previous` } as Trend
        })()
      : null

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<BarChart3 className="h-5 w-5" />}
        tone="violet"
        eyebrow="Insights"
        title="Analytics"
        description="Team-wide trends across ShopNest coaching sessions. Reports without an AI score are excluded."
        actions={
          <Button variant="secondary" icon={<RefreshCw className="h-4 w-4" aria-hidden />} onClick={load} loading={loading}>
            Refresh
          </Button>
        }
      />

      {error && <ErrorState title="Could not load analytics" message={error} onRetry={load} />}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Sessions" value={sum?.total_sessions ?? 0} icon={<MessagesSquare className="h-4 w-4" aria-hidden />} tone="blue" loading={loading} />
        <StatTile
          label="Scored reports"
          value={sum?.completed_reports ?? 0}
          hint={sum?.fallback_reports_excluded ? `${sum.fallback_reports_excluded} fallback excluded` : undefined}
          icon={<FileText className="h-4 w-4" aria-hidden />}
          tone="green"
          loading={loading}
        />
        <StatTile label="Messages analysed" value={sum?.total_messages ?? 0} icon={<BarChart3 className="h-4 w-4" aria-hidden />} tone="violet" loading={loading} />
        <StatTile
          label="Avg quality score"
          value={sum?.completed_reports ? `${sum.avg_resolution_score}` : '—'}
          hint="Out of 100"
          icon={<Gauge className="h-4 w-4" aria-hidden />}
          tone="amber"
          trend={qualityTrend}
          loading={loading}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <ChartCard icon={<Target className="h-4 w-4" />} tone="blue" title="Intent distribution" description="Customer messages by e-commerce intent" loading={loading} empty={!intents.length}>
          <BarChart data={intents} layout="vertical" margin={{ top: 4, right: 16, bottom: 0, left: 24 }}>
            <CartesianGrid stroke="rgb(var(--c-line))" strokeDasharray="3 3" horizontal={false} />
            <XAxis type="number" allowDecimals={false} tick={axis} />
            <YAxis type="category" dataKey="intent" width={140} tick={axis} tickFormatter={short(20)} interval={0} />
            <RTooltip contentStyle={tooltipStyle} cursor={{ fill: 'rgb(var(--c-surface-muted))' }} />
            <Bar dataKey="count" name="Messages" fill={chartColor(1)} radius={[0, 4, 4, 0]} />
          </BarChart>
        </ChartCard>

        <ChartCard icon={<Activity className="h-4 w-4" />} tone="amber" title="Frustration vs quality" description="Last 10 scored sessions" loading={loading} empty={!trend.length}>
          <LineChart data={trend} margin={{ top: 4, right: 16, bottom: 0, left: -16 }}>
            <CartesianGrid stroke="rgb(var(--c-line))" strokeDasharray="3 3" />
            <XAxis dataKey="label" tick={axis} />
            <YAxis domain={[0, 100]} tick={axis} />
            <RTooltip contentStyle={tooltipStyle} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Line type="monotone" dataKey="average_frustration" name="Avg frustration" stroke={toneColor('amber')} strokeWidth={2.5} connectNulls />
            <Line type="monotone" dataKey="resolution_score" name="Quality score" stroke={chartColor(2)} strokeWidth={2.5} connectNulls />
          </LineChart>
        </ChartCard>

        <ChartCard icon={<ShieldAlert className="h-4 w-4" />} tone="red" title="Top escalation triggers" description="Most frequent across scored reports" loading={loading} empty={!triggers.length}>
          <BarChart data={triggers} layout="vertical" margin={{ top: 4, right: 16, bottom: 0, left: 24 }}>
            <CartesianGrid stroke="rgb(var(--c-line))" strokeDasharray="3 3" horizontal={false} />
            <XAxis type="number" allowDecimals={false} tick={axis} />
            <YAxis type="category" dataKey="trigger" width={190} tick={axis} tickFormatter={short(28)} interval={0} />
            <RTooltip contentStyle={tooltipStyle} cursor={{ fill: 'rgb(var(--c-surface-muted))' }} />
            <Bar dataKey="count" name="Reports" fill={toneColor('red')} radius={[0, 4, 4, 0]} />
          </BarChart>
        </ChartCard>

        <Card>
          <CardHeader icon={<BookX className="h-4 w-4" aria-hidden />} tone="blue" title="Knowledge gaps" description="Missing or misquoted ShopNest policy topics" />
          <div className="p-5">
            {loading ? (
              <Skeleton className="h-40" />
            ) : gaps.length ? (
              <ul className="divide-y divide-line">
                {gaps.map((g) => (
                  <li key={g} className="flex items-start gap-2 py-2.5 text-sm text-ink">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
                    {g}
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState illustration="docs" tone="blue" title="No knowledge gaps reported" className="py-6" />
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}

function ChartCard({
  title,
  description,
  icon,
  tone,
  loading,
  empty,
  children,
}: {
  icon?: React.ReactNode
  tone?: Tone
  title: string
  description: string
  loading: boolean
  empty: boolean
  children: React.ReactElement
}) {
  return (
    <Card>
      <CardHeader icon={icon} tone={tone} title={title} description={description} />
      <div className="p-5">
        {loading ? (
          <Skeleton className="h-64" />
        ) : empty ? (
          <EmptyState
            illustration="chart"
            tone={tone}
            title="No data yet"
            description="Run sessions and generate reports to populate this chart."
            className="h-64"
          />
        ) : (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              {children}
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </Card>
  )
}
