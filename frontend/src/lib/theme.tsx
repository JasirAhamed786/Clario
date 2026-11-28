import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

export const PALETTES = [
  { id: 'ocean', label: 'Ocean', description: 'Indigo-blue + teal', swatch: ['#3B5BDB', '#0D9488'] },
  { id: 'emerald', label: 'Emerald', description: 'Green + amber', swatch: ['#047857', '#D97706'] },
  { id: 'sunset', label: 'Sunset', description: 'Coral + violet', swatch: ['#C2410C', '#7C3AED'] },
  { id: 'royal', label: 'Royal', description: 'Violet + pink', swatch: ['#6D28D9', '#DB2777'] },
  { id: 'graphite', label: 'Graphite', description: 'Slate + blue, minimal', swatch: ['#334155', '#2563EB'] },
] as const

export type Palette = (typeof PALETTES)[number]['id']
export type Mode = 'light' | 'dark' | 'system'
export type Theme = 'light' | 'dark'

// Keys shared with the pre-paint script in index.html.
const PALETTE_KEY = 'clario-palette'
const MODE_KEY = 'clario-mode'
const LEGACY_KEY = 'clario-theme' // older builds stored 'light' | 'dark'

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* storage unavailable: choice just won't persist */
  }
}

function initialPalette(): Palette {
  const attr = document.documentElement.getAttribute('data-theme')
  return (PALETTES.some((p) => p.id === attr) ? attr : 'ocean') as Palette
}
function initialMode(): Mode {
  const m = read(MODE_KEY) ?? read(LEGACY_KEY)
  return m === 'light' || m === 'dark' || m === 'system' ? m : 'system'
}
const systemDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false

interface ThemeState {
  palette: Palette
  mode: Mode
  resolved: Theme
  setPalette: (p: Palette) => void
  setMode: (m: Mode) => void
  toggleDark: () => void
}

const ThemeContext = createContext<ThemeState | undefined>(undefined)

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [palette, setPaletteState] = useState<Palette>(initialPalette)
  const [mode, setModeState] = useState<Mode>(initialMode)
  const [sysDark, setSysDark] = useState<boolean>(systemDark)

  // Follow OS changes while in "system" mode.
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!mq) return
    const on = (e: MediaQueryListEvent) => setSysDark(e.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

  const resolved: Theme = mode === 'system' ? (sysDark ? 'dark' : 'light') : mode

  useEffect(() => {
    const root = document.documentElement
    root.setAttribute('data-theme', palette)
    root.classList.toggle('dark', resolved === 'dark')
  }, [palette, resolved])

  const setPalette = useCallback((p: Palette) => {
    setPaletteState(p)
    write(PALETTE_KEY, p)
  }, [])
  const setMode = useCallback((m: Mode) => {
    setModeState(m)
    write(MODE_KEY, m)
  }, [])
  const toggleDark = useCallback(() => setMode(resolved === 'dark' ? 'light' : 'dark'), [resolved, setMode])

  const value = useMemo(
    () => ({ palette, mode, resolved, setPalette, setMode, toggleDark }),
    [palette, mode, resolved, setPalette, setMode, toggleDark],
  )
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeState {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used within <ThemeProvider>')
  return ctx
}

/** Chart colours for the active theme (recharts). */
export const chartColor = (i: 1 | 2 | 3 | 4 | 5) => `rgb(var(--c-chart-${i}))`
