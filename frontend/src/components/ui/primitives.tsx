import React, { forwardRef, useId } from 'react'
import { AlertTriangle, Inbox, Loader2, RefreshCw } from 'lucide-react'

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

/* ─── Button ─────────────────────────────────────────────────────── */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
type ButtonSize = 'sm' | 'md' | 'lg'

const variantCls: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-fg hover:bg-primary-hover shadow-card',
  secondary: 'bg-surface text-ink border border-line-strong hover:bg-surface-muted',
  ghost: 'text-ink-muted hover:bg-surface-muted hover:text-ink',
  danger: 'bg-danger text-white hover:bg-danger/90 shadow-card',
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

/* ─── Card ───────────────────────────────────────────────────────── */

export function Card({
  className,
  children,
  as: As = 'section',
  ...rest
}: React.HTMLAttributes<HTMLElement> & { as?: 'section' | 'div' | 'article' }) {
  return (
    <As className={cn('card', className)} {...rest}>
      {children}
    </As>
  )
}

export function CardHeader({
  title,
  description,
  icon,
  action,
  className,
}: {
  title: React.ReactNode
  description?: React.ReactNode
  icon?: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex items-start justify-between gap-3 border-b border-line px-5 py-4', className)}>
      <div className="flex min-w-0 items-start gap-3">
        {icon && (
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-text">
            {icon}
          </span>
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

export type Tone = 'neutral' | 'primary' | 'accent' | 'success' | 'warning' | 'danger' | 'info'

const toneCls: Record<Tone, string> = {
  neutral: 'bg-surface-muted text-ink-muted border-line',
  primary: 'bg-primary-soft text-primary-text border-primary/20',
  accent: 'bg-accent-soft text-accent-text border-accent/25',
  success: 'bg-success-soft text-success-text border-success/25',
  warning: 'bg-warning-soft text-warning-text border-warning/30',
  danger: 'bg-danger-soft text-danger-text border-danger/25',
  info: 'bg-info-soft text-info-text border-info/25',
}

export function Badge({
  tone = 'neutral',
  icon,
  className,
  children,
}: {
  tone?: Tone
  icon?: React.ReactNode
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
  title,
  description,
  action,
  className,
}: {
  icon?: React.ReactNode
  title: string
  description?: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-10 text-center', className)}>
      <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-surface-muted text-ink-subtle">
        {icon ?? <Inbox className="h-5 w-5" aria-hidden />}
      </span>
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

export function meterTone(value: number, thresholds: [number, number] = [45, 75]): Tone {
  if (value >= thresholds[1]) return 'danger'
  if (value >= thresholds[0]) return 'warning'
  return 'success'
}

const meterFill: Record<Tone, string> = {
  neutral: 'bg-ink-subtle',
  primary: 'bg-primary',
  accent: 'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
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
        <div className={cn('h-full rounded-full transition-[width] duration-500', meterFill[t])} style={{ width: `${v}%` }} />
      </div>
    </div>
  )
}

/* ─── StatTile ───────────────────────────────────────────────────── */

export function StatTile({
  label,
  value,
  hint,
  icon,
  tone = 'primary',
  loading,
}: {
  label: string
  value: React.ReactNode
  hint?: React.ReactNode
  icon?: React.ReactNode
  tone?: Tone
  loading?: boolean
}) {
  return (
    <Card as="div" className="p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-ink-muted">{label}</p>
        {icon && (
          <span className={cn('flex h-8 w-8 items-center justify-center rounded-lg border', toneCls[tone])}>{icon}</span>
        )}
      </div>
      {loading ? (
        <Skeleton className="mt-3 h-8 w-20" />
      ) : (
        <p className="mt-2 font-display text-3xl font-semibold tracking-tight text-ink">{value}</p>
      )}
      {hint && <p className="mt-1 text-xs text-ink-subtle">{hint}</p>}
    </Card>
  )
}

/* ─── Page header ────────────────────────────────────────────────── */

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string
  title: string
  description?: React.ReactNode
  actions?: React.ReactNode
}) {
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
