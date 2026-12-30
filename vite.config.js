import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'node:path'
import { runtimeBuild } from './scripts/build.mjs'
import { isolation, serveFile } from './scripts/static.mjs'

function runtimeStatic() {
  return {
    name: 'runtime-static',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!/^\/(cheerpj|clang|pyodide|java)\//.test(req.url)) return next()
        serveFile(server.config.publicDir, req, res)
      })
    },
    configurePreviewServer(server) {
      const dist = resolve(server.config.root, server.config.build.outDir)
      server.middlewares.use((req, res, next) => {
        if (!req.url.startsWith('/runtimes/')) return next()
        serveFile(dist, req, res)
      })
    },
  }
}

export default defineConfig(({ command, mode }) => ({
  plugins: [vue(), command === 'build' ? runtimeBuild(mode === 'web') : runtimeStatic()],
  server: { headers: isolation },
  preview: { headers: isolation },
  build: { target: 'es2022' },
}))
