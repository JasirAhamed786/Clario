import React from 'react'
import { Check, Laptop, Moon, Palette, Sun } from 'lucide-react'
import { Popover, cn } from '../ui'
import { PALETTES, useTheme, type Mode } from '../../lib/theme'

const MODES: Array<{ value: Mode; label: string; icon: React.ElementType }> = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Laptop },
]

/** Palette icon → popover with colour swatches and a Light/Dark/System switch. */
export default function ThemePicker() {
  const { palette, mode, setPalette, setMode } = useTheme()
  return (
    <Popover
      label="Theme"
      trigger={({ open, props }) => (
        <button
          type="button"
          {...props}
          aria-label="Change colour theme"
          className={cn(
            'flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink',
            open && 'bg-surface-muted text-ink',
          )}
        >
          <Palette className="h-4 w-4" aria-hidden />
        </button>
      )}
    >
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-subtle">Colour theme</p>
      <div role="radiogroup" aria-label="Colour theme" className="grid grid-cols-5 gap-2">
        {PALETTES.map((p) => {
          const active = p.id === palette
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`${p.label}: ${p.description}`}
              title={`${p.label}: ${p.description}`}
              onClick={() => setPalette(p.id)}
              className={cn(
                'group flex flex-col items-center gap-1 rounded-lg p-1 transition-colors hover:bg-surface-muted',
                active && 'bg-surface-muted',
              )}
            >
              <span
                className={cn(
                  'relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-full ring-2 ring-offset-2 ring-offset-surface-raised',
                  active ? 'ring-ink' : 'ring-transparent',
                )}
                style={{ background: `linear-gradient(135deg, ${p.swatch[0]} 0 55%, ${p.swatch[1]} 55% 100%)` }}
              >
                {active && <Check className="h-4 w-4 text-white drop-shadow" aria-hidden />}
              </span>
              <span className="text-[11px] font-medium text-ink-muted">{p.label}</span>
            </button>
          )
        })}
      </div>

      <p className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-ink-subtle">Appearance</p>
      <div role="radiogroup" aria-label="Appearance" className="grid grid-cols-3 gap-1 rounded-lg bg-surface-muted p-1">
        {MODES.map((m) => {
          const active = m.value === mode
          return (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setMode(m.value)}
              className={cn(
                'flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors',
                active ? 'bg-surface text-ink shadow-card' : 'text-ink-muted hover:text-ink',
              )}
            >
              <m.icon className="h-3.5 w-3.5" aria-hidden />
              {m.label}
            </button>
          )
        })}
      </div>
    </Popover>
  )
}
