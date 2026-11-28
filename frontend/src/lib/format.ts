import type { Tone } from '../components/ui'

export function shortId(id: string | null | undefined): string {
  return id ? id.slice(0, 8) : '—'
}

export function formatINR(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return `₹${Math.round(value).toLocaleString('en-IN')}`
}

export function formatTime(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export function formatDate(iso?: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
}

export function humanize(key: string | null | undefined, labels?: Record<string, string>): string {
  if (!key) return 'Unknown'
  return labels?.[key] ?? key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

export function riskTone(level?: string | null): Tone {
  if (level === 'high') return 'danger'
  if (level === 'medium') return 'warning'
  return 'success'
}

export function emotionTone(emotion?: string | null): Tone {
  const e = (emotion ?? '').toLowerCase()
  if (['angry', 'urgent'].includes(e)) return 'danger'
  if (['frustrated', 'disappointed', 'anxious'].includes(e)) return 'warning'
  if (['satisfied', 'calm'].includes(e)) return 'success'
  if (e === 'confused') return 'info'
  return 'neutral'
}

export function scoreTone(score: number | null | undefined): Tone {
  if (score == null) return 'neutral'
  if (score >= 75) return 'success'
  if (score >= 50) return 'warning'
  return 'danger'
}
