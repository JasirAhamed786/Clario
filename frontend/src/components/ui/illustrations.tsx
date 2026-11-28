import React from 'react'
import type { Tone } from './primitives'

// Original inline-SVG illustrations built from simple shapes. Colours come from
// theme tokens, so every palette (and dark mode) recolours them automatically.

const v = (name: string, a = 1) => `rgb(var(--c-${name}) / ${a})`
const toneToken: Record<Tone, string> = {
  neutral: 'ink-subtle',
  primary: 'primary',
  accent: 'accent',
  success: 'success',
  warning: 'warning',
  danger: 'danger',
  info: 'info',
  blue: 'blue',
  violet: 'violet',
  green: 'green',
  teal: 'teal',
  amber: 'amber',
  red: 'red',
}

export type IllustrationKind = 'inbox' | 'chat' | 'shield' | 'chart' | 'report' | 'docs' | 'bulb'

function Sparkle({ x, y, s = 1, fill }: { x: number; y: number; s?: number; fill: string }) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${s})`}
      d="M0 -8 C1 -2 2 -1 8 0 C2 1 1 2 0 8 C-1 2 -2 1 -8 0 C-2 -1 -1 -2 0 -8Z"
      fill={fill}
    />
  )
}

/** Small empty-state illustration (128×96). */
export function Illustration({ kind, tone = 'primary', className }: { kind: IllustrationKind; tone?: Tone; className?: string }) {
  const c = toneToken[tone]
  const base = (
    <>
      <ellipse cx="64" cy="86" rx="44" ry="6" fill={v('ink', 0.06)} />
      <circle cx="64" cy="46" r="38" fill={v(c, 0.1)} />
      <Sparkle x={104} y={18} s={0.8} fill={v('accent', 0.8)} />
      <Sparkle x={22} y={26} s={0.55} fill={v(c, 0.6)} />
    </>
  )
  const body: Record<IllustrationKind, React.ReactNode> = {
    inbox: (
      <>
        <rect x="38" y="30" width="52" height="38" rx="8" fill={v('surface')} stroke={v(c)} strokeWidth="2.5" />
        <path d="M38 52h14l4 7h16l4-7h14" fill="none" stroke={v(c)} strokeWidth="2.5" strokeLinejoin="round" />
      </>
    ),
    chat: (
      <>
        <rect x="30" y="24" width="46" height="28" rx="10" fill={v(c)} />
        <path d="M40 52l-4 8 12-8z" fill={v(c)} />
        <rect x="52" y="42" width="46" height="26" rx="10" fill={v('surface')} stroke={v('accent')} strokeWidth="2.5" />
        <circle cx="66" cy="55" r="2.5" fill={v('accent')} />
        <circle cx="75" cy="55" r="2.5" fill={v('accent')} />
        <circle cx="84" cy="55" r="2.5" fill={v('accent')} />
      </>
    ),
    shield: (
      <>
        <path d="M64 20l24 9v17c0 15-10 25-24 30-14-5-24-15-24-30V29z" fill={v('surface')} stroke={v(c)} strokeWidth="2.5" />
        <path d="M54 47l7 7 13-14" fill="none" stroke={v(c)} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
    chart: (
      <>
        <rect x="34" y="24" width="60" height="46" rx="8" fill={v('surface')} stroke={v('line-strong')} strokeWidth="2" />
        <rect x="44" y="50" width="8" height="12" rx="2" fill={v(c, 0.5)} />
        <rect x="58" y="40" width="8" height="22" rx="2" fill={v(c)} />
        <rect x="72" y="32" width="8" height="30" rx="2" fill={v('accent')} />
      </>
    ),
    report: (
      <>
        <rect x="42" y="18" width="44" height="56" rx="6" fill={v('surface')} stroke={v(c)} strokeWidth="2.5" />
        <rect x="50" y="30" width="28" height="4" rx="2" fill={v(c, 0.6)} />
        <rect x="50" y="40" width="22" height="4" rx="2" fill={v('line-strong')} />
        <rect x="50" y="50" width="26" height="4" rx="2" fill={v('line-strong')} />
        <circle cx="84" cy="66" r="10" fill={v('accent')} />
        <path d="M79 66l4 4 6-7" fill="none" stroke={v('surface')} strokeWidth="2.5" strokeLinecap="round" />
      </>
    ),
    docs: (
      <>
        <rect x="48" y="22" width="40" height="50" rx="6" fill={v(c, 0.18)} />
        <rect x="40" y="28" width="40" height="50" rx="6" fill={v('surface')} stroke={v(c)} strokeWidth="2.5" />
        <rect x="48" y="40" width="24" height="4" rx="2" fill={v(c, 0.6)} />
        <rect x="48" y="50" width="20" height="4" rx="2" fill={v('line-strong')} />
        <rect x="48" y="60" width="24" height="4" rx="2" fill={v('line-strong')} />
      </>
    ),
    bulb: (
      <>
        <circle cx="64" cy="40" r="16" fill={v(c, 0.25)} stroke={v(c)} strokeWidth="2.5" />
        <rect x="57" y="56" width="14" height="10" rx="3" fill={v('surface')} stroke={v(c)} strokeWidth="2.5" />
        <path d="M64 30v10l5 4" fill="none" stroke={v(c)} strokeWidth="2.5" strokeLinecap="round" />
      </>
    ),
  }
  return (
    <svg viewBox="0 0 128 96" className={className} aria-hidden focusable="false">
      {base}
      {body[kind]}
    </svg>
  )
}

/** Home hero scene: chat bubbles, a ShopNest shopping bag and sparkles. */
export function HeroIllustration({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 360 260" className={className} aria-hidden focusable="false">
      <defs>
        <linearGradient id="hero-bag" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={v('primary')} />
          <stop offset="1" stopColor={v('accent')} />
        </linearGradient>
      </defs>
      {/* soft blobs */}
      <circle cx="210" cy="130" r="110" fill={v('primary', 0.08)} />
      <circle cx="290" cy="70" r="46" fill={v('accent', 0.14)} />
      <circle cx="90" cy="200" r="34" fill={v('primary', 0.12)} />

      {/* shopping bag */}
      <path d="M170 92 h96 l10 120 a10 10 0 0 1 -10 11 h-96 a10 10 0 0 1 -10 -11z" fill="url(#hero-bag)" />
      <path d="M194 104 v-18 a24 24 0 0 1 48 0 v18" fill="none" stroke={v('primary-fg', 0.9)} strokeWidth="7" strokeLinecap="round" />
      <circle cx="194" cy="108" r="5" fill={v('primary-fg', 0.9)} />
      <circle cx="242" cy="108" r="5" fill={v('primary-fg', 0.9)} />
      <path d="M200 160 l12 12 24 -26" fill="none" stroke={v('primary-fg')} strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />

      {/* customer bubble */}
      <rect x="40" y="46" width="128" height="52" rx="16" fill={v('surface')} stroke={v('line-strong')} strokeWidth="2" />
      <path d="M62 98 l-6 16 22 -16z" fill={v('surface')} stroke={v('line-strong')} strokeWidth="2" strokeLinejoin="round" />
      <rect x="56" y="62" width="82" height="7" rx="3.5" fill={v('ink-subtle', 0.45)} />
      <rect x="56" y="76" width="56" height="7" rx="3.5" fill={v('ink-subtle', 0.3)} />

      {/* coaching bubble */}
      <rect x="226" y="176" width="116" height="48" rx="16" fill={v('green-soft')} stroke={v('green')} strokeWidth="2" />
      <circle cx="246" cy="200" r="9" fill={v('green')} />
      <path d="M242 200 l3 3 6 -6" fill="none" stroke={v('surface')} strokeWidth="2.5" strokeLinecap="round" />
      <rect x="262" y="192" width="64" height="6" rx="3" fill={v('green-text', 0.55)} />
      <rect x="262" y="203" width="44" height="6" rx="3" fill={v('green-text', 0.35)} />

      {/* risk pill */}
      <rect x="64" y="150" width="88" height="30" rx="15" fill={v('amber-soft')} stroke={v('amber')} strokeWidth="2" />
      <circle cx="82" cy="165" r="6" fill={v('amber')} />
      <rect x="94" y="161" width="44" height="7" rx="3.5" fill={v('amber-text', 0.6)} />

      <Sparkle x={300} y={132} s={1.3} fill={v('accent')} />
      <Sparkle x={150} y={30} s={0.9} fill={v('primary')} />
      <Sparkle x={330} y={30} s={0.7} fill={v('primary', 0.6)} />
      <Sparkle x={36} y={140} s={0.7} fill={v('accent', 0.7)} />
    </svg>
  )
}
