import { useId } from 'react'

/**
 * Clario mark: a C-shaped speech bubble (the customer conversation) with a
 * spark in its opening (real-time AI coaching). The tile gradient follows the
 * active theme's primary → accent colours; public/favicon.svg is the same mark
 * with the default Ocean colours baked in.
 */
export function ClarioLogo({ className, title = 'Clario' }: { className?: string; title?: string }) {
  const gid = useId()
  return (
    <svg viewBox="0 0 48 48" className={className} role="img" aria-label={title}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: 'rgb(var(--c-primary))' }} />
          <stop offset="1" style={{ stopColor: 'rgb(var(--c-accent))' }} />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="12" fill={`url(#${gid})`} />
      <g style={{ fill: 'rgb(var(--c-primary-fg))', stroke: 'rgb(var(--c-primary-fg))' }}>
        <path d="M29.6 15.4 A11 11 0 1 0 29.6 30.6" fill="none" strokeWidth="4.5" strokeLinecap="round" />
        <path d="M16.05 35 L8.6 38.4 L10.18 29.63 L14.29 31.17 Z" strokeWidth="1" strokeLinejoin="round" />
        <path
          d="M33.8 16.8 C34.3 21.1 35.7 22.5 40 23 C35.7 23.5 34.3 24.9 33.8 29.2 C33.3 24.9 31.9 23.5 27.6 23 C31.9 22.5 33.3 21.1 33.8 16.8 Z"
          stroke="none"
        />
      </g>
    </svg>
  )
}
