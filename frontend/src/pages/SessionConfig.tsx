import React, { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bot, ClipboardPaste, History, Play, PlusCircle } from 'lucide-react'
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ErrorState,
  Input,
  PageHeader,
  Select,
  Skeleton,
  cn,
  useToast,
} from '../components/ui'
import { useDomain } from '../context/DomainContext'
import { useSession } from '../context/SessionContext'
import type { CreateSessionModeBackend } from '../services/api'
import { formatINR } from '../lib/format'

const MODES: Array<{ value: CreateSessionModeBackend; title: string; text: string; icon: React.ElementType }> = [
  { value: 'Simulator', title: 'Simulator', text: 'An AI shopper plays the scenario and reacts to your replies.', icon: Bot },
  { value: 'Manual', title: 'Manual (paste messages)', text: 'Paste real customer messages from your live chat tool.', icon: ClipboardPaste },
  { value: 'Replay', title: 'Replay transcript', text: 'Upload a past Customer:/Agent: transcript and step through it.', icon: History },
]

export default function SessionConfig() {
  const { domain, loading, error, reload } = useDomain()
  const session = useSession()
  const navigate = useNavigate()
  const toast = useToast()

  const [mode, setMode] = useState<CreateSessionModeBackend>('Simulator')
  const [scenario, setScenario] = useState('')
  const [persona, setPersona] = useState('')
  const [category, setCategory] = useState('')
  const [orderValue, setOrderValue] = useState('')
  const [payment, setPayment] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [loadId, setLoadId] = useState('')
  const [loadingExisting, setLoadingExisting] = useState(false)

  // Fill defaults once the profile arrives.
  useEffect(() => {
    if (!domain) return
    const d = domain.defaults
    setScenario((v) => v || d.scenario_preset)
    setPersona((v) => v || d.persona)
    setCategory((v) => v || d.product_category)
    setOrderValue((v) => v || String(d.order_value))
    setPayment((v) => v || d.payment_method)
  }, [domain])

  const preset = useMemo(() => domain?.scenario_presets.find((s) => s.id === scenario), [domain, scenario])
  const personaInfo = useMemo(() => domain?.personas.find((p) => p.id === persona), [domain, persona])

  // Picking a preset suggests its product category.
  const onScenario = (id: string) => {
    setScenario(id)
    const sp = domain?.scenario_presets.find((s) => s.id === id)
    if (sp) setCategory(sp.category)
  }

  const valueNum = Number(orderValue)
  const valueError = !String(orderValue).trim()
    ? 'Enter the order value in rupees'
    : !Number.isFinite(valueNum) || valueNum < 0
      ? 'Enter a valid amount in rupees'
      : null
  const codLimitWarn = payment === 'Cash on Delivery' && valueNum > 50000

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (valueError) return
    setFormError(null)
    setSubmitting(true)
    try {
      await session.startSession({
        mode,
        persona: personaInfo?.label ?? null,
        product_category: category,
        order_value: valueNum,
        payment_method: payment,
        scenario_preset: scenario,
      })
      toast.success('Session started', preset?.label)
      navigate('/console')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not start the session'
      setFormError(msg)
      toast.error('Could not start the session', msg)
    } finally {
      setSubmitting(false)
    }
  }

  const loadExisting = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!loadId.trim()) return
    setLoadingExisting(true)
    try {
      await session.loadExistingSession(loadId.trim())
      toast.success('Session loaded')
      navigate('/console')
    } catch (err) {
      toast.error('Could not load that session', err instanceof Error ? err.message : undefined)
    } finally {
      setLoadingExisting(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<PlusCircle className="h-5 w-5" />}
        tone="primary"
        eyebrow="Setup"
        title="New coaching session"
        description="Configure the ShopNest order and situation. Clario uses these details to simulate the shopper and ground its coaching."
      />

      {error && <ErrorState title="Could not load scenarios" message={error} onRetry={reload} />}

      <form onSubmit={submit} className="grid gap-6 xl:grid-cols-3" noValidate>
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader icon={<Bot className="h-4 w-4" />} tone="violet" title="Mode" description="How customer messages arrive in the console" />
            <fieldset className="grid gap-3 p-5 md:grid-cols-3">
              <legend className="sr-only">Session mode</legend>
              {MODES.map((m) => {
                const active = mode === m.value
                return (
                  <label
                    key={m.value}
                    className={cn(
                      'relative flex cursor-pointer flex-col gap-2 rounded-xl border p-4 transition-colors',
                      'focus-within:ring-2 focus-within:ring-primary',
                      active ? 'border-primary bg-primary-soft' : 'border-line hover:border-line-strong',
                    )}
                  >
                    <input
                      type="radio"
                      name="mode"
                      value={m.value}
                      checked={active}
                      onChange={() => setMode(m.value)}
                      className="sr-only"
                    />
                    <m.icon className={cn('h-5 w-5', active ? 'text-primary-text' : 'text-ink-subtle')} aria-hidden />
                    <span className="text-sm font-semibold text-ink">{m.title}</span>
                    <span className="text-xs text-ink-muted">{m.text}</span>
                  </label>
                )
              })}
            </fieldset>
          </Card>

          <Card>
            <CardHeader icon={<ClipboardPaste className="h-4 w-4" />} tone="blue" title="Scenario & customer" description="Presets come from the ShopNest domain profile" />
            <div className="grid gap-5 p-5 md:grid-cols-2">
              {loading || !domain ? (
                Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16" />)
              ) : (
                <>
                  <Select
                    label="Scenario preset"
                    value={scenario}
                    onChange={(e) => onScenario(e.target.value)}
                    options={domain.scenario_presets.map((s) => ({ value: s.id, label: s.label }))}
                    help={preset?.description ?? 'The situation the customer is contacting ShopNest about.'}
                  />
                  <Select
                    label="Customer persona"
                    value={persona}
                    onChange={(e) => setPersona(e.target.value)}
                    options={domain.personas.map((p) => ({ value: p.id, label: p.label }))}
                    help={personaInfo?.description ?? 'Shapes how the simulated shopper writes and reacts.'}
                  />
                  <Select
                    label="Product category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    options={domain.product_categories.map((c) => ({ value: c, label: c }))}
                    help="Affects which return window and policies apply (e.g. 7 days for fashion)."
                  />
                  <Select
                    label="Payment method"
                    value={payment}
                    onChange={(e) => setPayment(e.target.value)}
                    options={domain.payment_methods.map((c) => ({ value: c, label: c }))}
                    help="Determines the refund timeline Clario should quote."
                  />
                  <Input
                    label="Order value (₹)"
                    type="number"
                    min={0}
                    step={1}
                    inputMode="numeric"
                    value={orderValue}
                    onChange={(e) => setOrderValue(e.target.value)}
                    error={valueError}
                    help={
                      codLimitWarn
                        ? 'Above the ₹50,000 COD limit; the simulator will treat this as an exception.'
                        : 'Orders above ₹25,000 with an unresolved problem must be escalated.'
                    }
                  />
                </>
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="xl:sticky xl:top-24">
            <CardHeader title="Summary" />
            <dl className="space-y-3 p-5 text-sm">
              <Row label="Mode" value={<Badge tone="primary">{mode}</Badge>} />
              <Row label="Scenario" value={preset?.label ?? '—'} />
              <Row label="Persona" value={personaInfo?.label ?? '—'} />
              <Row label="Order" value={`${category || '—'} · ${formatINR(valueNum)}`} />
              <Row label="Payment" value={payment || '—'} />
            </dl>
            <div className="border-t border-line p-5">
              {formError && <p className="mb-3 text-sm text-danger-text" role="alert">{formError}</p>}
              <Button
                type="submit"
                className="w-full"
                size="lg"
                loading={submitting}
                disabled={!domain || !!valueError}
                icon={<Play className="h-4 w-4" aria-hidden />}
              >
                {submitting ? (mode === 'Simulator' ? 'Starting simulator…' : 'Creating session…') : 'Start session'}
              </Button>
              {session.isSessionActive && (
                <p className="mt-2 text-xs text-ink-subtle">Starting a new session replaces the active one.</p>
              )}
            </div>
          </Card>
        </div>
      </form>

      <Card>
        <CardHeader title="Load an existing session" description="Resume any earlier session (including pre-ShopNest sessions) by its ID." />
        <form onSubmit={loadExisting} className="flex flex-wrap items-end gap-3 p-5">
          <Input
            label="Session ID"
            value={loadId}
            onChange={(e) => setLoadId(e.target.value)}
            placeholder="e.g. 3f2a9c1e-…"
            wrapClassName="min-w-[280px] flex-1"
            className="font-mono"
          />
          <Button type="submit" variant="secondary" loading={loadingExisting} disabled={!loadId.trim()}>
            Load session
          </Button>
        </form>
      </Card>
    </div>
  )
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-ink-subtle">{label}</dt>
      <dd className="text-right font-medium text-ink">{value}</dd>
    </div>
  )
}
