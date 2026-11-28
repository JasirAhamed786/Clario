import React from 'react'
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
import { Badge, Button, Card, CardHeader, ErrorState, PageHeader, Skeleton } from '../components/ui'
import { useDomain } from '../context/DomainContext'
import { useSession } from '../context/SessionContext'

const STEPS = [
  {
    icon: ClipboardList,
    title: 'Pick a scenario',
    text: 'Choose a ShopNest case such as a delayed order, a refund past its timeline, or UPI debited with no order.',
  },
  {
    icon: MessagesSquare,
    title: 'Handle the chat',
    text: 'Talk to a simulated shopper, paste live customer messages, or replay a past transcript.',
  },
  {
    icon: Lightbulb,
    title: 'Get coached live',
    text: 'Intent, emotion, the right ShopNest policy, a ready-to-send reply and escalation risk on every turn.',
  },
]

export default function Home() {
  const navigate = useNavigate()
  const { domain, loading, error, reload } = useDomain()
  const session = useSession()
  const p = domain?.company_profile

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="E-commerce Support Copilot"
        title={`Coach every ${p?.brand ?? 'ShopNest'} support conversation in real time`}
        description="Clario reads each customer message, finds the exact ShopNest policy, drafts a compliant reply and flags escalation risk before it becomes a complaint."
        actions={
          <>
            {session.isSessionActive && (
              <Button variant="secondary" icon={<MessagesSquare className="h-4 w-4" aria-hidden />} onClick={() => navigate('/console')}>
                Resume console
              </Button>
            )}
            <Button icon={<PlusCircle className="h-4 w-4" aria-hidden />} onClick={() => navigate('/session')}>
              Start a session
            </Button>
          </>
        }
      />

      <section aria-labelledby="how-heading">
        <h2 id="how-heading" className="mb-3 text-sm font-semibold text-ink-muted">
          How it works
        </h2>
        <ol className="grid gap-4 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <Card as="div" className="h-full p-5">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-soft text-primary-text">
                    <s.icon className="h-4 w-4" aria-hidden />
                  </span>
                  <span className="font-mono text-xs text-ink-subtle">Step {i + 1}</span>
                </div>
                <h3 className="mt-3 text-base font-semibold text-ink">{s.title}</h3>
                <p className="mt-1 text-sm text-ink-muted">{s.text}</p>
              </Card>
            </li>
          ))}
        </ol>
      </section>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader
            icon={<Building2 className="h-4 w-4" aria-hidden />}
            title={`${p?.brand ?? 'ShopNest'} company profile`}
            description={p ? `${p.tagline} · ${p.type}` : 'The store this copilot supports'}
            action={<Badge tone="accent">Fictional store</Badge>}
          />
          <div className="p-5">
            {loading ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-16" />
                ))}
              </div>
            ) : error || !p ? (
              <ErrorState title="Could not load the company profile" message={error} onRetry={reload} />
            ) : (
              <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                <Fact icon={Truck} label="Delivery" value={`Standard ${p.delivery.standard}. Express ${p.delivery.express}.`} />
                <Fact icon={Undo2} label="Returns" value={`${p.returns.window_default}; ${p.returns.window_fashion}.`} />
                <Fact
                  icon={Wallet}
                  label="Refunds"
                  value={`UPI & wallet ${p.refunds.upi_wallet}; cards & net banking ${p.refunds.cards_netbanking}.`}
                />
                <Fact icon={Gauge} label="Goodwill limits" value={`Tier 1 ${p.goodwill_limits.tier1.toLowerCase()}; Tier 2 ${p.goodwill_limits.tier2.toLowerCase()}.`} />
                <Fact icon={Headphones} label="Support" value={`${p.support_channels.chat}; first response ${p.support_channels.sla_chat_first_response}.`} />
                <Fact icon={ShieldAlert} label="Escalation" value={p.escalation_matrix.map((e) => e.level).join(' → ')} />
              </dl>
            )}
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Quick actions" description="Jump straight into the workflow" />
          <ul className="divide-y divide-line">
            {[
              { to: '/session', icon: PlusCircle, title: 'New coaching session', text: 'Simulator, Manual or Replay' },
              { to: '/knowledge', icon: BookOpen, title: 'Knowledge base', text: 'ShopNest policy pack & uploads' },
              { to: '/reports', icon: ClipboardList, title: 'QA reports', text: 'Scores, sentiment and gaps' },
              { to: '/analytics', icon: Gauge, title: 'Analytics', text: 'Intents, triggers and trends' },
            ].map((a) => (
              <li key={a.to}>
                <button
                  type="button"
                  onClick={() => navigate(a.to)}
                  className="flex w-full items-center gap-3 px-5 py-3.5 text-left transition-colors hover:bg-surface-muted"
                >
                  <a.icon className="h-4 w-4 text-primary-text" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-ink">{a.title}</span>
                    <span className="block text-xs text-ink-subtle">{a.text}</span>
                  </span>
                  <ArrowRight className="h-4 w-4 text-ink-subtle" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  )
}

function Fact({ icon: Icon, label, value }: { icon: React.ElementType; label: string; value: string }) {
  return (
    <div className="flex gap-3">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-accent-text" aria-hidden />
      <div>
        <dt className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">{label}</dt>
        <dd className="mt-0.5 text-sm text-ink">{value}</dd>
      </div>
    </div>
  )
}
