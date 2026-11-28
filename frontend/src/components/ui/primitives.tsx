import React, { forwardRef, useId } from 'react'
import { AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, Loader2, RefreshCw } from 'lucide-react'
import { Illustration, type IllustrationKind } from './illustrations'

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

/* ─── Tones ──────────────────────────────────────────────────────── */

/**
 * Semantic tones. Theme tones (primary/accent) follow the active palette;
 * the hue tones (blue…red) are fixed feature colours used for icon chips.
 * Convention: intent/knowledge = blue, coaching = green, escalation = amber/red.
 */
export type Tone =
  | 'neutral'
  | 'primary'
  | 'accent'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'blue'
  | 'violet'
  | 'green'
  | 'teal'
  | 'amber'
  | 'red'

/** Soft tinted background + darker text (badges, chips). */
export const toneCls: Record<Tone, string> = {
  neutral: 'bg-surface-muted text-ink-muted border-line',
  primary: 'bg-primary-soft text-primary-text border-primary/20',
  accent: 'bg-accent-soft text-accent-text border-accent/25',
  success: 'bg-success-soft text-success-text border-success/25',
  warning: 'bg-warning-soft text-warning-text border-warning/30',
  danger: 'bg-danger-soft text-danger-text border-danger/25',
  info: 'bg-info-soft text-info-text border-info/25',
  blue: 'bg-blue-soft text-blue-text border-blue/25',
  violet: 'bg-violet-soft text-violet-text border-violet/25',
  green: 'bg-green-soft text-green-text border-green/25',
  teal: 'bg-teal-soft text-teal-text border-teal/25',
  amber: 'bg-amber-soft text-amber-text border-amber/30',
  red: 'bg-red-soft text-red-text border-red/25',
}

/** CSS variable (RGB triplet) behind each tone's solid colour. */
export const toneVar: Record<Tone, string> = {
  neutral: '--c-line-strong',
  primary: '--c-primary',
  accent: '--c-accent',
  success: '--c-success',
  warning: '--c-warning',
  danger: '--c-danger',
  info: '--c-info',
  blue: '--c-blue',
  violet: '--c-violet',
  green: '--c-green',
  teal: '--c-teal',
  amber: '--c-amber',
  red: '--c-red',
}
export const toneColor = (t: Tone, alpha = 1) => `rgb(var(${toneVar[t]}) / ${alpha})`

const solidCls: Record<Tone, string> = {
  neutral: 'bg-ink-subtle',
  primary: 'bg-primary',
  accent: 'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
  blue: 'bg-blue',
  violet: 'bg-violet',
  green: 'bg-green',
  teal: 'bg-teal',
  amber: 'bg-amber',
  red: 'bg-red',
}

/* ─── Button ─────────────────────────────────────────────────────── */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'tinted'
type ButtonSize = 'sm' | 'md' | 'lg'

const variantCls: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-fg hover:bg-primary-hover shadow-card',
  secondary: 'bg-surface text-ink border border-line-strong hover:bg-surface-muted',
  ghost: 'text-ink-muted hover:bg-surface-muted hover:text-ink',
  danger: 'bg-danger-soft text-danger-text border border-danger/40 hover:bg-danger/20',
  tinted: 'bg-primary-soft text-primary-text border border-primary/20 hover:bg-primary/15',
}
const sizeCls: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-12 px-5 text-sm gap-2',
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  icon?: React.ReactNode
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading = false, icon, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex items-center justify-center rounded-lg font-medium transition-colors',
        'disabled:cursor-not-allowed disabled:opacity-55',
        variantCls[variant],
        sizeCls[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  )
})

/* ─── Icon chip ──────────────────────────────────────────────────── */

export function IconChip({
  tone = 'primary',
  size = 'md',
  children,
  className,
}: {
  tone?: Tone
  size?: 'sm' | 'md' | 'lg'
  children: React.ReactNode
  className?: string
}) {
  const s = { sm: 'h-7 w-7 rounded-md', md: 'h-9 w-9 rounded-lg', lg: 'h-11 w-11 rounded-xl' }[size]
  return (
    <span className={cn('flex shrink-0 items-center justify-center border', s, toneCls[tone], className)} aria-hidden>
      {children}
    </span>
  )
}

/* ─── Card ───────────────────────────────────────────────────────── */

export interface CardProps extends React.HTMLAttributes<HTMLElement> {
  as?: 'section' | 'div' | 'article'
  /** Lift + coloured top edge on hover. */
  interactive?: boolean
  /** Colour of the hover top edge (defaults to primary). */
  edge?: Tone
  /** Coloured left border, e.g. insight cards coded by type. */
  stripe?: Tone
}

export function Card({ className, children, as: As = 'section', interactive, edge, stripe, style, ...rest }: CardProps) {
  const vars = edge ? ({ '--card-edge': `var(${toneVar[edge]})` } as React.CSSProperties) : undefined
  return (
    <As
      className={cn('card', interactive && 'card-hover', stripe && 'border-l-4', className)}
      style={{ ...vars, ...(stripe ? { borderLeftColor: toneColor(stripe) } : null), ...style }}
      {...rest}
    >
      {children}
    </As>
  )
}

export function CardHeader({
  title,
  description,
  icon,
  tone = 'primary',
  action,
  className,
}: {
  title: React.ReactNode
  description?: React.ReactNode
  icon?: React.ReactNode
  tone?: Tone
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex items-start justify-between gap-3 border-b border-line px-5 py-4', className)}>
      <div className="flex min-w-0 items-start gap-3">
        {icon && (
          <IconChip tone={tone} size="sm" className="mt-0.5">
            {icon}
          </IconChip>
        )}
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-ink">{title}</h2>
          {description && <p className="mt-0.5 text-sm text-ink-muted">{description}</p>}
        </div>
      </div>
      {action}
    </div>
  )
}

/* ─── Badge ──────────────────────────────────────────────────────── */

export function Badge({
  tone = 'neutral',
  icon,
  dot,
  className,
  children,
}: {
  tone?: Tone
  icon?: React.ReactNode
  /** Small solid status dot before the label. */
  dot?: boolean
  className?: string
  children: React.ReactNode
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium',
        toneCls[tone],
        className,
      )}
    >
      {dot && <span className={cn('h-1.5 w-1.5 rounded-full', solidCls[tone])} aria-hidden />}
      {icon}
      {children}
    </span>
  )
}

/* ─── Form fields ────────────────────────────────────────────────── */

interface FieldWrapProps {
  label?: React.ReactNode
  help?: React.ReactNode
  error?: string | null
  id: string
  children: React.ReactNode
  className?: string
}

function FieldWrap({ label, help, error, id, children, className }: FieldWrapProps) {
  return (
    <div className={className}>
      {label && (
        <label htmlFor={id} className="label">
          {label}
        </label>
      )}
      {children}
      {error ? (
        <p id={`${id}-err`} className="mt-1 text-xs text-danger-text" role="alert">
          {error}
        </p>
      ) : (
        help && (
          <p id={`${id}-help`} className="help">
            {help}
          </p>
        )
      )}
    </div>
  )
}

type Common = { label?: React.ReactNode; help?: React.ReactNode; error?: string | null; wrapClassName?: string }

export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & Common>(function Input(
  { label, help, error, wrapClassName, className, id, ...rest },
  ref,
) {
  const auto = useId()
  const fid = id ?? auto
  return (
    <FieldWrap label={label} help={help} error={error} id={fid} className={wrapClassName}>
      <input
        ref={ref}
        id={fid}
        aria-invalid={!!error || undefined}
        aria-describedby={error ? `${fid}-err` : help ? `${fid}-help` : undefined}
        className={cn('field h-10', error && 'border-danger', className)}
        {...rest}
      />
    </FieldWrap>
  )
})

export const Textarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement> & Common>(
  function Textarea({ label, help, error, wrapClassName, className, id, ...rest }, ref) {
    const auto = useId()
    const fid = id ?? auto
    return (
      <FieldWrap label={label} help={help} error={error} id={fid} className={wrapClassName}>
        <textarea
          ref={ref}
          id={fid}
          aria-invalid={!!error || undefined}
          aria-describedby={error ? `${fid}-err` : help ? `${fid}-help` : undefined}
          className={cn('field resize-y', error && 'border-danger', className)}
          {...rest}
        />
      </FieldWrap>
    )
  },
)

export const Select = forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement> & Common & { options: Array<{ value: string; label: string }> }
>(function Select({ label, help, error, wrapClassName, className, id, options, ...rest }, ref) {
  const auto = useId()
  const fid = id ?? auto
  return (
    <FieldWrap label={label} help={help} error={error} id={fid} className={wrapClassName}>
      <select
        ref={ref}
        id={fid}
        aria-describedby={help ? `${fid}-help` : undefined}
        className={cn('field h-10 pr-8', className)}
        {...rest}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </FieldWrap>
  )
})

/* ─── Skeleton / Empty / Error ───────────────────────────────────── */

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton', className)} aria-hidden />
}

export function EmptyState({
  icon,
  illustration = 'inbox',
  tone = 'primary',
  title,
  description,
  action,
  className,
}: {
  /** Legacy: small icon. When given without an explicit illustration it is shown in a chip. */
  icon?: React.ReactNode
  illustration?: IllustrationKind
  tone?: Tone
  title: string
  description?: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-10 text-center', className)}>
      <div className="relative mb-4">
        <Illustration kind={illustration} tone={tone} className="h-24 w-32" />
        {icon && (
          <IconChip tone={tone} size="sm" className="absolute -bottom-1 -right-1 bg-surface shadow-card">
            {icon}
          </IconChip>
        )}
      </div>
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-ink-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
  className,
}: {
  title?: string
  message?: string | null
  onRetry?: () => void
  className?: string
}) {
  return (
    <div
      role="alert"
      className={cn('flex items-start gap-3 rounded-xl border border-danger/30 bg-danger-soft p-4', className)}
    >
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger-text" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-danger-text">{title}</p>
        {message && <p className="mt-0.5 break-words text-sm text-danger-text/90">{message}</p>}
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden />} onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  )
}

/* ─── Meter (0–100) ──────────────────────────────────────────────── */

/** Sentiment / risk scale: green → amber → red. */
export function meterTone(value: number, thresholds: [number, number] = [45, 75]): Tone {
  if (value >= thresholds[1]) return 'danger'
  if (value >= thresholds[0]) return 'warning'
  return 'success'
}

export function Meter({
  value,
  label,
  tone,
  showValue = true,
  className,
}: {
  value: number
  label: string
  tone?: Tone
  showValue?: boolean
  className?: string
}) {
  const v = Math.max(0, Math.min(100, Math.round(Number.isFinite(value) ? value : 0)))
  const t = tone ?? meterTone(v)
  return (
    <div className={className}>
      <div className="mb-1.5 flex items-baseline justify-between text-xs">
        <span className="font-medium text-ink-muted">{label}</span>
        {showValue && <span className="font-mono font-medium text-ink">{v}/100</span>}
      </div>
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-surface-muted"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={v}
      >
        <div className={cn('h-full rounded-full transition-[width] duration-500', solidCls[t])} style={{ width: `${v}%` }} />
      </div>
    </div>
  )
}

/* ─── StatTile ───────────────────────────────────────────────────── */

export interface Trend {
  direction: 'up' | 'down' | 'flat'
  label: string
  /** Whether "up" is good (green) or bad (red). Default: up is good. */
  upIsGood?: boolean
}

export function StatTile({
  label,
  value,
  hint,
  icon,
  tone = 'primary',
  trend,
  loading,
}: {
  label: string
  value: React.ReactNode
  hint?: React.ReactNode
  icon?: React.ReactNode
  tone?: Tone
  trend?: Trend | null
  loading?: boolean
}) {
  const good = trend && trend.direction !== 'flat' && (trend.direction === 'up') === (trend.upIsGood ?? true)
  const TrendIcon = trend?.direction === 'up' ? ArrowUpRight : trend?.direction === 'down' ? ArrowDownRight : ArrowRight
  return (
    <Card as="div" interactive edge={tone} className="p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-ink-muted">{label}</p>
        {icon && <IconChip tone={tone}>{icon}</IconChip>}
      </div>
      {loading ? (
        <Skeleton className="mt-3 h-8 w-20" />
      ) : (
        <p className="mt-1 font-display text-3xl font-semibold tracking-tight text-ink">{value}</p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {trend && !loading && (
          <Badge tone={trend.direction === 'flat' ? 'neutral' : good ? 'success' : 'danger'} icon={<TrendIcon className="h-3 w-3" aria-hidden />}>
            {trend.label}
          </Badge>
        )}
        {hint && <p className="text-xs text-ink-subtle">{hint}</p>}
      </div>
    </Card>
  )
}

/* ─── Page header ────────────────────────────────────────────────── */

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  icon,
  tone = 'primary',
}: {
  eyebrow?: string
  title: string
  description?: React.ReactNode
  actions?: React.ReactNode
  /** When given, renders the coloured header band with an icon chip. */
  icon?: React.ReactNode
  tone?: Tone
}) {
  if (icon) {
    return (
      <header
        className="relative mb-6 overflow-hidden rounded-2xl border border-line px-6 py-5"
        style={{
          backgroundImage: `linear-gradient(120deg, ${toneColor(tone, 0.14)}, ${toneColor(tone, 0.04)} 55%, rgb(var(--c-surface)))`,
        }}
      >
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <IconChip tone={tone} size="lg">
              {icon}
            </IconChip>
            <div className="min-w-0">
              {eyebrow && <p className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">{eyebrow}</p>}
              <h1 className="text-2xl font-semibold text-ink">{title}</h1>
              {description && <p className="mt-0.5 max-w-3xl text-sm text-ink-muted">{description}</p>}
            </div>
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </header>
    )
  }
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-accent-text">{eyebrow}</p>}
        <h1 className="text-2xl font-semibold text-ink">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-ink-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  )
}
