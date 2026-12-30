// 将 node_modules 中的 WebAssembly 运行时复制到 public/ 下，实现完全本地化部署：
//   - pyodide (Python)        -> public/pyodide
//   - @yowasp/clang (C 编译器) -> public/clang
// 并为它们放置配套的 Web Worker 脚本。
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))

function fail(message) {
  console.error(`[copy-assets] 错误：${message}`)
  process.exit(1)
}

function copyTree(from, to, what) {
  if (!existsSync(from)) fail(`未找到 ${what}（${from}），请先运行 npm install`)
  console.log(`[copy-assets] 复制 ${what} -> ${to}`)
  mkdirSync(dirname(to), { recursive: true })
  cpSync(from, to, { recursive: true, force: true })
}

mkdirSync(join(root, 'public'), { recursive: true })

// 1. Pyodide（Python 运行时，约 14MB）
const pySource = join(root, 'node_modules/pyodide')
const pyTarget = join(root, 'public/pyodide')
mkdirSync(pyTarget, { recursive: true })
// 只发布 Worker 所需的文件，排除引用第三方脚本的上游演示页。
// 旧版本曾复制整个包，只清理内容与上游完全相同的生成文件。
for (const name of ['console.html', 'pyodide.mjs', 'pyodide.mjs.map', 'pyodide.js.map']) {
  const file = join(pyTarget, name)
  if (existsSync(file) && readFileSync(file).equals(readFileSync(join(pySource, name)))) unlinkSync(file)
}
for (const name of ['pyodide-lock.json', 'pyodide.asm.js', 'pyodide.asm.wasm', 'python_stdlib.zip']) {
  copyFileSync(join(pySource, name), join(pyTarget, name))
}
// Pyodide 0.27.8 默认在本地包缺失时回退到 CDN，改为只查找本站目录。
const loader = readFileSync(join(pySource, 'pyodide.js'), 'utf8')
const localLoader = loader.replace(/setCdnUrl\(`https:[^`]+`\)/, 'setCdnUrl(new URL("./",self.location.href).href)')
if (localLoader === loader) fail('请检查 Pyodide 包加载地址')
writeFileSync(join(pyTarget, 'pyodide.js'), localLoader.replace(/\/\/# sourceMappingURL=.*/, ''))
copyFileSync(join(root, 'scripts/workers/py-worker.js'), join(pyTarget, 'worker.js'))

// 2. yowasp clang（C 编译器，约 110MB，压缩后约 23MB）
copyTree(join(root, 'node_modules/@yowasp/clang'), join(root, 'public/clang'), '@yowasp/clang')
copyFileSync(join(root, 'scripts/workers/c-worker.js'), join(root, 'public/clang-worker.js'))

// 3. Java 运行时说明：public/cheerpj 由用户提供（CheerpJ 3），
//    public/java/tools.jar 为 OpenJDK 8 精简 javac，ide-bridge.jar 由 build-bridge 构建。
if (!existsSync(join(root, 'public/cheerpj/loader.js'))) {
  console.warn('[copy-assets] 警告：未找到 public/cheerpj/loader.js，Java 运行时会不可用')
}
if (!existsSync(join(root, 'public/java/tools.jar'))) {
  console.warn('[copy-assets] 警告：未找到 public/java/tools.jar，请按 README 获取')
}

console.log('[copy-assets] 完成')
