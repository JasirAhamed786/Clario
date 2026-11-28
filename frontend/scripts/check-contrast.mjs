// Re-checks WCAG AA (4.5:1) for every theme × mode defined in src/themes.css.
// Usage (from frontend/): node scripts/check-contrast.mjs
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('../src/themes.css', import.meta.url), 'utf8')

const blocks = {}
for (const m of css.matchAll(/:root(\.dark)?\[data-theme='(\w+)'\][^{]*\{([^}]*)\}/g)) {
  const vars = {}
  for (const v of m[3].matchAll(/--c-([\w-]+):\s*(\d+) (\d+) (\d+);/g)) vars[v[1]] = [+v[2], +v[3], +v[4]]
  blocks[`${m[2]}/${m[1] ? 'dark' : 'light'}`] = vars
}

const lum = ([r, g, b]) => {
  const ch = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)
}
const contrast = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const hues = ['blue', 'violet', 'green', 'teal', 'amber', 'red']
const pairs = [
  ['primary-fg', 'primary'], ['primary-fg', 'primary-hover'], ['ink', 'canvas'], ['ink-muted', 'canvas'],
  ['ink-muted', 'surface'], ['ink-subtle', 'surface'], ['ink-subtle', 'surface-muted'], ['ink-subtle', 'canvas'],
  ['primary-text', 'primary-soft'], ['primary-text', 'surface'], ['accent-text', 'accent-soft'],
  ['accent-text', 'surface'], ['sidebar-text', 'sidebar-bg'], ['sidebar-muted', 'sidebar-bg'],
  ['sidebar-text', 'sidebar-active'],
  ...hues.flatMap((h) => [[`${h}-text`, `${h}-soft`], [`${h}-text`, 'surface']]),
]

let failures = 0
for (const [name, vars] of Object.entries(blocks)) {
  let worst = Infinity
  for (const [fg, bg] of pairs) {
    if (!vars[fg] || !vars[bg]) {
      console.error(`MISSING ${name}: ${fg} or ${bg}`)
      failures++
      continue
    }
    const c = contrast(vars[fg], vars[bg])
    worst = Math.min(worst, c)
    if (c < 4.5) {
      console.error(`FAIL ${name}: ${fg} on ${bg} = ${c.toFixed(2)}`)
      failures++
    }
  }
  console.log(`${name.padEnd(16)} worst ${worst.toFixed(2)}  text-on-primary ${contrast(vars['primary-fg'], vars.primary).toFixed(2)}`)
}
console.log(failures ? `${failures} failure(s)` : `All ${Object.keys(blocks).length} theme variants pass WCAG AA`)
process.exit(failures ? 1 : 0)
