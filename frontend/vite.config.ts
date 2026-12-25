import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { checkApiBase, DEFAULT_API_BASE, headersFile, securityHeaders } from './csp'

export default defineConfig(({ command, mode }) => {
  const apiBase = loadEnv(mode, process.cwd()).VITE_API_BASE
  if (command === 'build') checkApiBase(apiBase) // every build mode; the dev server and tests use the default
  const headers = securityHeaders(apiBase ?? DEFAULT_API_BASE)
  return {
    plugins: [
      react(),
      {
        // dist/_headers is what the static host serves; `vite preview` sends the same values
        name: 'headers-file',
        apply: 'build',
        generateBundle() {
          this.emitFile({ type: 'asset', fileName: '_headers', source: headersFile(headers) })
        },
      },
    ],
    preview: { headers },
    // stylesheets are skipped in tests, except where a test reads one as text
    test: { environment: 'jsdom', css: { include: [/\.css\?raw/] }, include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.mjs'] },
  }
})
