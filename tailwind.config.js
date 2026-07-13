/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          'SF Pro Display',
          'Segoe UI',
          'Roboto',
          'Helvetica',
          'Arial',
          'sans-serif',
        ],
      },
      colors: {
        // Тематические токены: цвет зависит от активной темы (см. index.css).
        // ink = передний план (текст/границы), paper = фон, accent = акцент.
        ink: 'rgb(var(--ink) / <alpha-value>)',
        paper: 'rgb(var(--paper) / <alpha-value>)',
        accent: 'rgb(var(--accent-rgb) / <alpha-value>)',
      },
      borderRadius: {
        xl2: '18px',
        xl3: '26px',
      },
      boxShadow: {
        card: '0 8px 32px rgba(0,0,0,0.35)',
        lift: '0 20px 50px rgba(0,0,0,0.5)',
        glow: '0 8px 22px rgba(124,108,255,0.45)',
      },
      keyframes: {
        drift1: {
          '0%,100%': { transform: 'translate(0,0) scale(1)' },
          '50%': { transform: 'translate(6vw,5vh) scale(1.12)' },
        },
        drift2: {
          '0%,100%': { transform: 'translate(0,0) scale(1)' },
          '50%': { transform: 'translate(-5vw,4vh) scale(1.08)' },
        },
        drift3: {
          '0%,100%': { transform: 'translate(0,0) scale(1)' },
          '50%': { transform: 'translate(4vw,-6vh) scale(1.15)' },
        },
      },
      animation: {
        drift1: 'drift1 26s ease-in-out infinite',
        drift2: 'drift2 32s ease-in-out infinite',
        drift3: 'drift3 30s ease-in-out infinite',
      },
    },
  },
  plugins: [],
}
