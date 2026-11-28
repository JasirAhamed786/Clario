/** @type {import('tailwindcss').Config} */
const token = (name) => `rgb(var(--c-${name}) / <alpha-value>)`
const hue = (name) => ({ DEFAULT: token(name), soft: token(`${name}-soft`), text: token(`${name}-text`) })

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Semantic tokens: values live in src/themes.css (5 themes × light/dark).
        canvas: token('canvas'),
        surface: { DEFAULT: token('surface'), muted: token('surface-muted'), raised: token('surface-raised') },
        line: { DEFAULT: token('line'), strong: token('line-strong') },
        ink: { DEFAULT: token('ink'), muted: token('ink-muted'), subtle: token('ink-subtle') },
        primary: {
          DEFAULT: token('primary'),
          hover: token('primary-hover'),
          soft: token('primary-soft'),
          fg: token('primary-fg'),
          text: token('primary-text'),
        },
        accent: { DEFAULT: token('accent'), soft: token('accent-soft'), text: token('accent-text') },
        focus: token('ring'),
        sidebar: {
          DEFAULT: token('sidebar-bg'),
          text: token('sidebar-text'),
          muted: token('sidebar-muted'),
          active: token('sidebar-active'),
          border: token('sidebar-border'),
        },
        success: hue('success'),
        warning: hue('warning'),
        danger: hue('danger'),
        info: hue('info'),
        // Fixed feature hues for icon chips / semantic coding (theme-independent).
        blue: hue('blue'),
        violet: hue('violet'),
        green: hue('green'),
        teal: hue('teal'),
        amber: hue('amber'),
        red: hue('red'),
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Arial', 'sans-serif'],
        display: ['"Space Grotesk"', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 2px rgb(15 23 42 / 0.05), 0 1px 3px rgb(15 23 42 / 0.04)',
        raised: '0 8px 24px -8px rgb(15 23 42 / 0.18)',
        overlay: '0 16px 48px -12px rgb(15 23 42 / 0.28)',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0', transform: 'translateY(4px)' }, to: { opacity: '1', transform: 'none' } },
        'slide-in': { from: { transform: 'translateX(100%)' }, to: { transform: 'none' } },
      },
      animation: {
        'fade-in': 'fade-in 200ms ease-out both',
        'slide-in': 'slide-in 220ms ease-out both',
      },
    },
  },
  plugins: [],
}
