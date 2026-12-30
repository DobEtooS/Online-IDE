// 前端与三套环境独立发布。版本由各自文件内容决定，不依赖构建时间。
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'

const manifest = 'dist/runtimes/versions.json'
const mib = bytes => (bytes / 1048576).toFixed(2) + ' MiB'

function files(dir) {
  return readdirSync(dir, { recursive: true })
    .filter(name => statSync(join(dir, name)).isFile() && !name.split('/').some(part => part.startsWith('.')))
    .sort()
}

function plan(name, paths) {
  const compressed = name !== 'java'
  const hash = createHash('sha256')
  for (const path of paths) {
    hash.update(path).update('\0').update(createHash('sha256').update(readFileSync(join('public', path))).digest())
  }
  const prefix = '/runtimes/' + name + '-' + hash.digest('hex').slice(0, 16)
  return { prefix, paths, compressed }
}

function pack(out, { prefix, paths, compressed }) {
  let size = 0
  for (const path of paths) {
    const source = join('public', path)
    const dest = join(out, prefix, path) + (compressed ? '.br' : '')
    mkdirSync(dirname(dest), { recursive: true })
    if (compressed) {
      // 只保留 Brotli 版本。Java 的 JAR 和运行库保留原文件以支持 Range。
      writeFileSync(dest, brotliCompressSync(readFileSync(source), {
        params: { [constants.BROTLI_PARAM_QUALITY]: 5 },
      }))
    } else {
      copyFileSync(source, dest)
    }
    size += statSync(dest).size
  }
  console.log(prefix, mib(size))
}

function plans() {
  return {
    python: plan('python', ['worker.js', 'pyodide.js', 'pyodide.asm.js', 'pyodide.asm.wasm',
      'python_stdlib.zip', 'pyodide-lock.json'].map(file => 'pyodide/' + file)),
    clang: plan('clang', ['clang-worker.js', ...files('public/clang/gen')
      .filter(file => /\.(js|wasm|tar)$/.test(file)).map(file => 'clang/gen/' + file)]),
    java: plan('java', ['java/ide-bridge.jar', 'java/tools.jar', ...files('public/cheerpj')
      .filter(file => !file.startsWith('fc/')).map(file => 'cheerpj/' + file)]),
  }
}

// 开发时直接使用 public。仅构建界面时沿用上次完整构建记录的版本。
export function runtimeBuild(webOnly) {
  if (webOnly && !existsSync(manifest)) {
    throw new Error('未找到 ' + manifest + '，请先执行 npm run build 或取回已部署的版本清单')
  }
  const bundles = webOnly ? {} : plans()
  const versions = webOnly ? JSON.parse(readFileSync(manifest, 'utf8'))
    : Object.fromEntries(Object.entries(bundles).map(([key, value]) => [key, value.prefix]))
  const out = webOnly ? 'dist-web' : 'dist'
  return {
    name: 'ide-runtime-build',
    config() {
      return {
        define: { __RUNTIMES__: JSON.stringify(versions) },
        build: { outDir: out, copyPublicDir: false },
      }
    },
    writeBundle() {
      copyFileSync('public/orange.svg', join(out, 'orange.svg'))
      const front = files(out).reduce((sum, file) => sum + statSync(join(out, file)).size, 0)
      console.log('前端', mib(front))
      if (webOnly) return
      for (const bundle of Object.values(bundles)) pack(out, bundle)
      writeFileSync(manifest, JSON.stringify(versions, null, 2) + '\n')
      console.log('合计', mib(files(out).reduce((sum, file) => sum + statSync(join(out, file)).size, 0)))
    },
  }
}
