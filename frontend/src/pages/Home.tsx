import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  BookOpen,
  Building2,
  ClipboardList,
  Gauge,
  Headphones,
  Lightbulb,
  MessagesSquare,
  PlusCircle,
  ShieldAlert,
  Truck,
  Undo2,
  Wallet,
} from 'lucide-react'
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Drawer,
  ErrorState,
  HeroIllustration,
  IconChip,
  Skeleton,
  cn,
  type Tone,
} from '../components/ui'
import { useDomain } from '../context/DomainContext'
import { useSession } from '../context/SessionContext'
import { getAnalyticsDashboard, getEscalationAlerts, listSessions } from '../services/api'

const STEPS: Array<{ icon: React.ElementType; tone: Tone; title: string; text: string }> = [
  {
    icon: ClipboardList,
    tone: 'blue',
    title: 'Pick a scenario',
    text: 'A ShopNest case such as a delayed order, a late refund, or UPI debited with no order.',
  },
  {
    icon: MessagesSquare,
    tone: 'violet',
    title: 'Handle the chat',
    text: 'Talk to a simulated shopper, paste live messages, or replay a past transcript.',
  },
  {
    icon: Lightbulb,
    tone: 'green',
    title: 'Get coached live',
    text: 'Intent, emotion, the right policy, a ready reply and escalation risk on every turn.',
  },
]

interface Kpis {
  sessionsToday: number | null
  avgQuality: number | null
  openEscalations: number | null
}

// Home KPIs are cached briefly: every visit to Home used to refetch the whole
// analytics dashboard, 200 sessions and the alert queue.
const KPI_TTL_MS = 30_000
let kpiCache: { at: number; kpis: Kpis } | null = null

function useHomeKpis(): { kpis: Kpis; loading: boolean } {
  const fresh = kpiCache && Date.now() - kpiCache.at < KPI_TTL_MS ? kpiCache.kpis : null
  const [kpis, setKpis] = useState<Kpis>(fresh ?? { sessionsToday: null, avgQuality: null, openEscalations: null })
  const [loading, setLoading] = useState(!fresh)
  useEffect(() => {
    if (fresh) return
    let alive = true
    const today = new Date().toDateString()
    Promise.allSettled([getAnalyticsDashboard(), listSessions(200), getEscalationAlerts('high')]).then(([a, s, e]) => {
      if (!alive) return
      const next: Kpis = {
        avgQuality:
          a.status === 'fulfilled' && a.value.summary.completed_reports ? a.value.summary.avg_resolution_score : null,
        sessionsToday:
          s.status === 'fulfilled'
            ? s.value.sessions.filter((x) => {
                const d = new Date(x.created_at.endsWith('Z') ? x.created_at : `${x.created_at}Z`)
                return d.toDateString() === today
              }).length
            : null,
        openEscalations: e.status === 'fulfilled' ? e.value.alerts.length : null,
      }
      // Cache only complete results, so a failed request is retried next visit.
      if (a.status === 'fulfilled' && s.status === 'fulfilled' && e.status === 'fulfilled') {
        kpiCache = { at: Date.now(), kpis: next }
      }
      setKpis(next)
      setLoading(false)
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return { kpis, loading }
}

export default function Home() {
  const navigate = useNavigate()
  const { domain, loading, error, reload } = useDomain()
  const session = useSession()
  const { kpis, loading: kpiLoading } = useHomeKpis()
  const [policyOpen, setPolicyOpen] = useState(false)
  const p = domain?.company_profile
  const brand = p?.brand ?? 'ShopNest'

  return (
    <div className="space-y-6">
      {/* ── Hero ── */}
      <section className="hero-wash relative overflow-hidden rounded-2xl border border-line shadow-card">
        <div className="grid items-center gap-6 p-6 lg:grid-cols-12 lg:p-8">
          <div className="lg:col-span-7">
            <Badge tone="accent" dot>
              E-commerce Support Copilot
            </Badge>
            <h1 className="mt-3 text-3xl font-semibold leading-tight text-ink xl:text-4xl">
              Coach every <span className="text-primary-text">{brand}</span> conversation in real time
            </h1>
            <p className="mt-3 max-w-xl text-base text-ink-muted">
              Clario reads each customer message, finds the exact {brand} policy, drafts a compliant reply and flags
              escalation risk before it becomes a complaint.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button size="lg" icon={<PlusCircle className="h-4 w-4" aria-hidden />} onClick={() => navigate('/session')}>
                Start a session
              </Button>
              {session.isSessionActive ? (
                <Button size="lg" variant="secondary" icon={<MessagesSquare className="h-4 w-4" aria-hidden />} onClick={() => navigate('/console')}>
                  Resume console
                </Button>
              ) : (
                <Button size="lg" variant="secondary" icon={<BookOpen className="h-4 w-4" aria-hidden />} onClick={() => navigate('/knowledge')}>
                  Browse policies
                </Button>
              )}
            </div>
          </div>
          <div className="relative lg:col-span-5">
            <HeroIllustration className="mx-auto h-auto w-full max-w-[360px]" />
            <div className="mt-2 grid grid-cols-3 gap-2">
              <KpiChip tone="blue" label="Sessions today" value={kpis.sessionsToday} loading={kpiLoading} />
              <KpiChip
                tone="green"
                label="Avg quality"
                value={kpis.avgQuality != null ? Math.round(kpis.avgQuality) : null}
                suffix="/100"
                loading={kpiLoading}
              />
              <KpiChip tone="red" label="High-risk alerts" value={kpis.openEscalations} loading={kpiLoading} />
            </div>
          </div>
        </div>
      </section>

      {/* ── How it works: connected steps ── */}
      <section aria-labelledby="how-heading" className="card p-5">
        <h2 id="how-heading" className="mb-4 text-sm font-semibold text-ink-muted">
          How it works
        </h2>
        <ol className="relative grid gap-6 md:grid-cols-3">
          <span className="absolute left-[16.66%] right-[16.66%] top-5 hidden h-0.5 bg-line md:block" aria-hidden />
          {STEPS.map((s, i) => (
            <li key={s.title} className="relative flex flex-col items-center text-center">
              <span
                className={cn(
                  'relative z-10 flex h-10 w-10 items-center justify-center rounded-full border-4 border-surface font-display text-sm font-semibold shadow-card',
                  // *-text shades keep the number legible (AA) in light and dark.
                  { blue: 'bg-blue-text', violet: 'bg-violet-text', green: 'bg-green-text' }[s.tone as 'blue'],
                  'text-surface',
                )}
              >
                {i + 1}
              </span>
              <div className="mt-3 flex items-center gap-2">
                <IconChip tone={s.tone} size="sm">
                  <s.icon className="h-3.5 w-3.5" />
                </IconChip>
                <h3 className="text-base font-semibold text-ink">{s.title}</h3>
              </div>
              <p className="mt-1.5 max-w-xs text-sm text-ink-muted">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <div className="grid gap-6 xl:grid-cols-12">
        {/* ── Company profile tiles ── */}
        <Card className="xl:col-span-8">
          <CardHeader
            icon={<Building2 className="h-4 w-4" />}
            tone="primary"
            title={`${brand} company profile`}
            description={p ? p.tagline : 'The store this copilot supports'}
            action={
              <Button variant="tinted" size="sm" onClick={() => setPolicyOpen(true)} disabled={!p}>
                View full policy
              </Button>
            }
          />
          <div className="p-5">
            {loading ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-24" />
                ))}
              </div>
            ) : error || !p ? (
              <ErrorState title="Could not load the company profile" message={error} onRetry={reload} />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Tile tone="blue" icon={Truck} label="Delivery" value={`Standard ${p.delivery.standard}`} />
                <Tile tone="teal" icon={Undo2} label="Returns" value={p.returns.window_default} />
                <Tile tone="green" icon={Wallet} label="Refunds" value={`UPI & wallet ${p.refunds.upi_wallet}; cards ${p.refunds.cards_netbanking}`} />
                <Tile tone="amber" icon={Gauge} label="Goodwill" value={`Tier 1 ${p.goodwill_limits.tier1.toLowerCase()}`} />
                <Tile tone="violet" icon={Headphones} label="Support" value={`${p.support_channels.chat}; reply in ${p.support_channels.sla_chat_first_response}`} />
                <Tile tone="red" icon={ShieldAlert} label="Escalation" value={p.escalation_matrix.map((e) => e.level).join(' → ')} />
              </div>
            )}
          </div>
        </Card>

        {/* ── Quick actions ── */}
        <Card className="xl:col-span-4">
          <CardHeader title="Quick actions" description="Jump straight into the workflow" />
          <ul className="divide-y divide-line">
            {[
              { to: '/session', icon: PlusCircle, tone: 'primary' as Tone, title: 'New coaching session', text: 'Simulator, Manual or Replay' },
              { to: '/knowledge', icon: BookOpen, tone: 'blue' as Tone, title: 'Knowledge base', text: `${brand} policy pack & uploads` },
              { to: '/reports', icon: ClipboardList, tone: 'green' as Tone, title: 'QA reports', text: 'Scores, sentiment and gaps' },
              { to: '/analytics', icon: Gauge, tone: 'violet' as Tone, title: 'Analytics', text: 'Intents, triggers and trends' },
            ].map((a) => (
              <li key={a.to}>
                <button
                  type="button"
                  onClick={() => navigate(a.to)}
                  className="group flex w-full items-center gap-3 px-5 py-3.5 text-left transition-colors hover:bg-surface-muted"
                >
                  <IconChip tone={a.tone}>
                    <a.icon className="h-4 w-4" />
                  </IconChip>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-ink">{a.title}</span>
                    <span className="block text-xs text-ink-subtle">{a.text}</span>
                  </span>
                  <ArrowRight className="h-4 w-4 text-ink-subtle transition-transform group-hover:translate-x-0.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {p && (
        <Drawer
          open={policyOpen}
          onClose={() => setPolicyOpen(false)}
          title={`${brand} policy summary`}
          description="Every value comes from the company profile (GET /api/domain)."
          icon={
            <IconChip tone="primary">
              <Building2 className="h-4 w-4" />
            </IconChip>
          }
        >
          <dl className="space-y-4 text-sm">
            <PolicyRow label="Delivery" value={`Standard ${p.delivery.standard}. Express ${p.delivery.express}. ${p.delivery.serviceability}.`} />
            <PolicyRow label="Returns" value={`${p.returns.window_default}; ${p.returns.window_fashion}.`} />
            <PolicyRow label="Non-returnable" value={p.returns.non_returnable.join(', ')} />
            <PolicyRow label="Exchanges" value={p.exchanges} />
            <PolicyRow
              label="Refunds"
              value={`${p.refunds.trigger}: UPI & wallet ${p.refunds.upi_wallet}; cards & net banking ${p.refunds.cards_netbanking}; COD ${p.refunds.cod}.`}
            />
            <PolicyRow label="Debited, no order" value={p.payment_debited_no_order} />
            <PolicyRow label="Cash on Delivery" value={`Up to ${p.cod.max_order_value}; ${p.cod.handling_fee} handling fee. ${p.cod.restrictions}.`} />
            <PolicyRow label="Cancellation" value={p.cancellation} />
            <PolicyRow label="Damaged / wrong item" value={p.damaged_wrong_item} />
            <PolicyRow label="Warranty" value={p.warranty} />
            <PolicyRow label="Coupons" value={`${p.coupons.rules.join('; ')}. Goodwill coupon up to ${p.coupons.goodwill_coupon_limit}.`} />
            <PolicyRow label="Membership" value={`${p.membership.name} ${p.membership.price}: ${p.membership.benefits.join(', ')}.`} />
            <PolicyRow label="Goodwill limits" value={`Tier 1 ${p.goodwill_limits.tier1}; Tier 2 ${p.goodwill_limits.tier2}; ${p.goodwill_limits.above}.`} />
            <PolicyRow label="Escalation matrix" value={p.escalation_matrix.map((e) => `${e.level} (${e.sla})`).join(' → ')} />
            <PolicyRow label="Mandatory escalation" value={p.mandatory_escalation_triggers.join('; ')} />
            <PolicyRow label="Support channels" value={`${p.support_channels.chat}; ${p.support_channels.email} (${p.support_channels.sla_email_response}); ${p.support_channels.phone}`} />
            <PolicyRow label="Tone" value={p.tone_guidelines.join('; ')} />
          </dl>
        </Drawer>
      )}
    </div>
  )
}

function KpiChip({
  tone,
  label,
  value,
  suffix,
  loading,
}: {
  tone: Tone
  label: string
  value: number | null
  suffix?: string
  loading: boolean
}) {
  const bar = { blue: 'bg-blue', green: 'bg-green', red: 'bg-red' }[tone as 'blue'] ?? 'bg-primary'
  return (
    <div className="relative overflow-hidden rounded-xl border border-line bg-surface/90 px-3 py-2.5 shadow-card backdrop-blur">
      <span className={cn('absolute inset-x-0 top-0 h-1', bar)} aria-hidden />
      <p className="truncate text-[11px] font-medium text-ink-muted">{label}</p>
      {loading ? (
        <Skeleton className="mt-1 h-6 w-10" />
      ) : (
        <p className="font-display text-xl font-semibold text-ink">
          {value ?? '—'}
          {value != null && suffix && <span className="text-xs font-medium text-ink-subtle">{suffix}</span>}
        </p>
      )}
    </div>
  )
}

function Tile({ tone, icon: Icon, label, value }: { tone: Tone; icon: React.ElementType; label: string; value: string }) {
  return (
    <Card as="div" interactive edge={tone} className="p-4">
      <div className="flex items-center gap-2.5">
        <IconChip tone={tone} size="sm">
          <Icon className="h-3.5 w-3.5" />
        </IconChip>
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">{label}</p>
      </div>
      <p className="mt-2 text-sm leading-snug text-ink">{value}</p>
    </Card>
  )
}

function PolicyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-b border-line pb-3 last:border-0">
      <dt className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">{label}</dt>
      <dd className="mt-1 text-ink">{value}</dd>
    </div>
  )
}
