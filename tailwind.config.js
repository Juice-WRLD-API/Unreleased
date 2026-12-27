// A theme color that is a plain variable. Tailwind can't add an opacity to one by
// itself: `bg-surface/80` compiled to nothing at all, with no warning.
// The plain class still gives the variable alone (its opacity is a var() too).
const themed = (color) => ({ opacityValue }) =>
  opacityValue === undefined || `${opacityValue}`.startsWith('var(')
    ? color
    : `color-mix(in srgb, ${color} calc(${opacityValue} * 100%), transparent)`

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/renderer/src/**/*.{js,ts,jsx,tsx}', './src/renderer/index.html'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        current: themed('currentColor'),
        surface: {
          DEFAULT: themed('var(--surface)'),
          raised: themed('var(--surface-raised)'),
          overlay: themed('var(--surface-overlay)'),
          highest: themed('var(--surface-highest)'),
        },
        sidebar: themed('var(--sidebar)'),
        titlebar: themed('var(--titlebar)'),
        accent: {
          DEFAULT: 'rgb(var(--accent-rgb) / <alpha-value>)',
          hover: 'rgb(var(--accent-hover-rgb) / <alpha-value>)',
        },
        text: {
          primary: themed('var(--text-primary)'),
          secondary: themed('var(--text-secondary)'),
          muted: themed('var(--text-muted)')
        }
      },
      opacity: { 12: '0.12' },
      fontFamily: {
        // Resolves to the user's chosen app font (lib/fonts.ts), written onto
        // <html> by useThemeEffects. index.css seeds the same system stack as
        // the :root default, so first paint matches the old hardcoded value.
        sans: 'var(--font-app)'
      }
    }
  },
  plugins: []
}
