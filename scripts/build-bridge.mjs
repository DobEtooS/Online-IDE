// 用本机 JDK 编译 java-src/ide 下的桥接源码，产出 public/java/ide-bridge.jar。
// 目标字节码版本 52（Java 8），与浏览器内 CheerpJ 的 Java 8 运行时一致；
// com.sun.* 编译期类全部来自精简 tools.jar（JDK 8 javac），与本机 JDK 版本无关。
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const toolsJar = join(root, 'public/java/tools.jar')
const srcDir = join(root, 'java-src/ide')
const outDir = join(root, '.bridge-build')
const targetJar = join(root, 'public/java/ide-bridge.jar')

if (!existsSync(toolsJar)) {
  console.error('[build-bridge] 错误：缺少 public/java/tools.jar')
  process.exit(1)
}

rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

const args = [
  '-source', '8', '-target', '8',
  '-Xlint:-options',
  '-encoding', 'UTF-8',
  '-cp', toolsJar,
  '-d', outDir,
  join(srcDir, 'Bridge.java'),
  join(srcDir, 'Guard.java'),
  join(srcDir, 'LoopGuard.java'),
  join(srcDir, 'ConsoleInputStream.java'),
  join(srcDir, 'ConsoleOutputStream.java'),
  join(srcDir, 'Json.java'),
]

console.log('[build-bridge] javac', args.join(' '))
execFileSync('javac', args, { stdio: 'inherit' })

mkdirSync(dirname(targetJar), { recursive: true })
rmSync(targetJar, { force: true })
console.log(`[build-bridge] jar cf ${targetJar}`)
// 固定归档时间，避免仅更新界面时意外使整个 Java 缓存失效。
const fixedDate = execFileSync('jar', ['--help'], { encoding: 'utf8' }).includes('--date=')
const jarArgs = fixedDate
  ? ['--create', '--file', targetJar, '--date=2020-01-01T00:00:00Z']
  : ['cf', targetJar]
execFileSync('jar', [...jarArgs, '-C', outDir, '.'], { stdio: 'inherit' })

rmSync(outDir, { recursive: true, force: true })
console.log('[build-bridge] 完成')
