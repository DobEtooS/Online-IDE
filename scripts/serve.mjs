import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { serveFile } from './static.mjs'

const root = resolve('dist')
const port = Number(process.env.PORT || 4173)
if (!existsSync(resolve(root, 'index.html'))) throw new Error('请先运行 npm run build')

createServer((req, res) => serveFile(root, req, res)).listen(port, () => {
  console.log(`大橘的IDE 已启动: http://localhost:${port}`)
})
