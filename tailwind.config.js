/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Paleta de status dos agents
        running: '#3b82f6',
        checkpoint: '#f59e0b',
        done: '#22c55e',
        failed: '#ef4444',
        idle: '#64748b'
      },
      fontFamily: {
        // Sans do Bitbucket (empacotada via @font-face no index.css).
        sans: [
          'Atlassian Sans',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'Roboto',
          'Oxygen',
          'Ubuntu',
          'Helvetica Neue',
          'sans-serif'
        ],
        // Mono do Bitbucket (Atlassian Mono, empacotada via @font-face).
        mono: [
          'Atlassian Mono',
          'SFMono-Regular',
          'Consolas',
          'JetBrains Mono',
          'Liberation Mono',
          'Menlo',
          'ui-monospace',
          'monospace'
        ]
      }
    }
  },
  plugins: []
}
