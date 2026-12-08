/** @type {import('tailwindcss').Config} */
export default {
  content: ['./app.html', './popup.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: { 950: '#07060d', 900: '#0d0b18', 850: '#121024', 800: '#17142c', 700: '#221d3d', 600: '#2e2850', 500: '#4a4370', 400: '#7c74a6', 300: '#a9a2cf', 200: '#d6d1f0' },
        brand: { 300: '#d8b4fe', 400: '#c084fc', 500: '#a855f7', 600: '#9333ea', 700: '#7e22ce' },
        hot: { 300: '#f9a8d4', 400: '#f472b6', 500: '#ec4899', 600: '#db2777' },
      },
      fontFamily: { sans: ['Inter', 'Segoe UI', 'system-ui', 'sans-serif'] },
      boxShadow: { glow: '0 0 0 1px rgba(168,85,247,.25), 0 10px 40px -10px rgba(168,85,247,.45)' },
      keyframes: {
        'fade-in': { from: { opacity: 0, transform: 'translateY(4px)' }, to: { opacity: 1, transform: 'none' } },
        pulseDot: { '0%,100%': { opacity: 1 }, '50%': { opacity: 0.35 } },
      },
      animation: { 'fade-in': 'fade-in .25s ease-out', 'pulse-dot': 'pulseDot 1.4s ease-in-out infinite' },
    },
  },
  plugins: [],
};
