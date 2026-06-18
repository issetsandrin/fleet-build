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
        // Mono usada pelo Bitbucket em blocos de código.
        mono: [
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
