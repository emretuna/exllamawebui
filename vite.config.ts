import path from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'

// Injects the production Content-Security-Policy into the built index.html only:
// the dev server needs inline scripts (react-refresh preamble) and websockets.
function cspPlugin(): Plugin {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    // React writes inline style attributes; Tailwind ships its stylesheet from 'self'.
    "style-src 'self' 'unsafe-inline'",
    // Chat attachments are data: URLs read from IndexedDB.
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    // The TabbyAPI base URL is runtime-configurable (localhost, LAN, Tailscale, HTTPS)
    // and the model browser calls huggingface.co, so API origins cannot be pinned here.
    "connect-src 'self' http: https:",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
  return {
    name: 'inject-csp',
    apply: 'build',
    transformIndexHtml() {
      return [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' }]
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), cspPlugin()],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 5173, strictPort: true },
})
