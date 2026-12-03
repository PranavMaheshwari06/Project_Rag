import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { DEFAULT_API_BASE, headersFile, securityHeaders } from './csp'

export default defineConfig(({ mode }) => {
  const headers = securityHeaders(loadEnv(mode, process.cwd()).VITE_API_BASE ?? DEFAULT_API_BASE)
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
    test: { environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.mjs'] },
  }
})
