/** @type {import('tailwindcss').Config} */
const token = (name) => `rgb(var(--c-${name}) / <alpha-value>)`

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Semantic tokens: values live in src/styles.css (light + dark).
        canvas: token('canvas'),
        surface: { DEFAULT: token('surface'), muted: token('surface-muted'), raised: token('surface-raised') },
        line: { DEFAULT: token('line'), strong: token('line-strong') },
        ink: { DEFAULT: token('ink'), muted: token('ink-muted'), subtle: token('ink-subtle') },
        primary: { DEFAULT: token('primary'), hover: token('primary-hover'), soft: token('primary-soft'), fg: token('primary-fg'), text: token('primary-text') },
        accent: { DEFAULT: token('accent'), soft: token('accent-soft'), text: token('accent-text') },
        success: { DEFAULT: token('success'), soft: token('success-soft'), text: token('success-text') },
        warning: { DEFAULT: token('warning'), soft: token('warning-soft'), text: token('warning-text') },
        danger: { DEFAULT: token('danger'), soft: token('danger-soft'), text: token('danger-text') },
        info: { DEFAULT: token('info'), soft: token('info-soft'), text: token('info-text') },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Arial', 'sans-serif'],
        display: ['"Space Grotesk"', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 2px rgb(15 23 42 / 0.05)',
        raised: '0 4px 16px -4px rgb(15 23 42 / 0.12)',
        overlay: '0 16px 48px -12px rgb(15 23 42 / 0.28)',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0', transform: 'translateY(4px)' }, to: { opacity: '1', transform: 'none' } },
        shimmer: { '100%': { transform: 'translateX(100%)' } },
      },
      animation: {
        'fade-in': 'fade-in 200ms ease-out both',
      },
    },
  },
  plugins: [],
}
