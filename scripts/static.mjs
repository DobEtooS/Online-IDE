import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { createBrotliDecompress } from 'node:zlib'

export const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.map': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.ttc': 'font/collection',
  '.wasm': 'application/wasm',
  '.jar': 'application/java-archive',
  '.zip': 'application/zip',
  '.data': 'application/octet-stream',
  '.bin': 'application/octet-stream',
}

// 开发、预览和独立服务器共用相同的 MIME、隔离头和 Range 处理。
export function serveFile(root, req, res) {
  for (const [name, value] of Object.entries(isolation)) res.setHeader(name, value)
  let path
  try {
    path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
  } catch {
    return res.writeHead(400).end()
  }
  if (path === '/') path = '/index.html'
  const file = resolve(root, '.' + path)
  if (!file.startsWith(root + sep) || path.includes('\0')) return res.writeHead(403).end()
  const packed = /^\/runtimes\/(python|clang)-[a-f0-9]+\//.test(path)
  const source = packed ? file + '.br' : file
  if (!existsSync(source) || !statSync(source).isFile()) return res.writeHead(404).end('Not Found')
  const size = statSync(source).size
  const versioned = /^\/(assets\/|runtimes\/(python|clang|java)-[a-f0-9]+\/)/.test(path)
  res.setHeader('Cache-Control', versioned ? 'public, max-age=31536000, immutable' : 'no-cache')
  res.setHeader('Content-Type', MIME[extname(file)] || 'application/octet-stream')
  if (packed) {
    res.setHeader('Vary', 'Accept-Encoding')
    if (!/\bbr\b/.test(req.headers['accept-encoding'] || '')) {
      if (req.method === 'HEAD') return res.end()
      return createReadStream(source).pipe(createBrotliDecompress()).pipe(res)
    }
    res.setHeader('Content-Encoding', 'br')
  } else {
    res.setHeader('Accept-Ranges', 'bytes')
  }

  const range = !packed && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '')
  const options = {}
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
    const end = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1
    if (start > end) return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
    res.statusCode = 206
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
    res.setHeader('Content-Length', end - start + 1)
    Object.assign(options, { start, end })
  } else {
    res.setHeader('Content-Length', size)
  }
  if (req.method === 'HEAD') return res.end()
  createReadStream(source, options).pipe(res)
}
