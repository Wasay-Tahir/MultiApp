/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        wa: {
          bg: '#0b141a',
          panel: '#111b21',
          surface: '#1f2c34',
          hover: '#2a3942',
          border: '#222d34',
          green: '#00a884',
          greenDark: '#005c4b',
          bubbleIn: '#202c33',
          bubbleOut: '#005c4b',
          text: '#e9edef',
          muted: '#8696a0',
          canvas: '#efeae2',
          danger: '#f15c6d',
          warn: '#ffbc2d',
        },
      },
      fontFamily: {
        sans: ['"Segoe UI"', 'Helvetica Neue', 'Helvetica', 'Lucida Grande', 'Arial', 'Ubuntu', 'Cantarell', 'Fira Sans', 'sans-serif'],
      },
      keyframes: {
        'fade-in': { from: { opacity: '0', transform: 'translateY(4px)' }, to: { opacity: '1', transform: 'none' } },
        'slide-in': { from: { opacity: '0', transform: 'translateX(16px)' }, to: { opacity: '1', transform: 'none' } },
        blink: { '0%, 80%, 100%': { opacity: '0.2' }, '40%': { opacity: '1' } },
      },
      animation: {
        'fade-in': 'fade-in 180ms ease-out',
        'slide-in': 'slide-in 220ms ease-out',
        blink: 'blink 1.4s infinite both',
      },
    },
  },
  plugins: [],
};
