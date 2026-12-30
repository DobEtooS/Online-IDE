// C/C++ 运行 Worker（经典 Worker，被复制到 public/clang-worker.js）。
// 流程：加载本地 @yowasp/clang（WASM 版 Clang/LLD），把 C/C++ 源码编译为
// wasm32-wasi 模块，再用内置的最小 WASI host 执行并捕获标准输入输出。
// 全部资源来自本站（public/clang），不访问任何 CDN。
'use strict'

const CLANG_BASE = new URL('./clang/gen/', self.location.href).href

const C_STANDARDS = new Set(['c++11', 'c++14', 'c++17', 'c++20', 'c++23', 'c89', 'c99', 'c11', 'c17', 'c23'])

const STATE_REQUEST = 1
const STATE_DATA = 2
const STATE_EOF = 3
const STDIN_BUF_SIZE = 8192

// 输出上限（字符数），防止异常程序刷爆页面
const MAX_OUTPUT_CHARS = 200000

let toolchain = null
let toolchainLoading = null
let written = 0

// ---- 同步标准输入桥（SharedArrayBuffer + Atomics） ----
let stdinSab = null
let stdinCtrl = null
let stdinBuf = null
let stdinAvailable = false
let inputUnavailableSent = false

function stdinInit() {
  try {
    stdinSab = new SharedArrayBuffer(16 + STDIN_BUF_SIZE)
    stdinCtrl = new Int32Array(stdinSab, 0, 4)
    stdinBuf = new Uint8Array(stdinSab, 16, STDIN_BUF_SIZE)
    stdinAvailable = true
  } catch {
    stdinAvailable = false
    if (!inputUnavailableSent) {
      inputUnavailableSent = true
      self.postMessage({ type: 'input-unavailable' })
    }
  }
}

/** 同步读取一行；返回 null 表示输入结束。 */
function stdinReadLine() {
  if (!stdinAvailable) return null
  stdinCtrl[0] = STATE_REQUEST
  stdinCtrl[1] = 0
  self.postMessage({ type: 'input-request', sab: stdinSab })
  for (;;) {
    Atomics.wait(stdinCtrl, 0, STATE_REQUEST, 60000)
    const state = Atomics.load(stdinCtrl, 0)
    if (state === STATE_DATA) {
      const len = stdinCtrl[1]
      if (len < 0) return null
      // TextDecoder 不接受 SharedArrayBuffer 视图，先复制到普通缓冲区
      const bytes = new Uint8Array(len)
      bytes.set(stdinBuf.subarray(0, len))
      return new TextDecoder().decode(bytes)
    }
    if (state === STATE_EOF) {
      return null
    }
    // 虚假唤醒：继续等待
  }
}

stdinInit()

// ---- 交互式标准输入缓冲：按行索取，逐字节供给 wasm 程序 ----
const encoder = new TextEncoder()
let pendingLine = null
let pendingPos = 0
let stdinEof = false

function resetStdin() {
  pendingLine = null
  pendingPos = 0
  stdinEof = false
}

function refillStdin() {
  if (stdinEof) return false
  const line = stdinReadLine()
  if (line === null) {
    stdinEof = true
    return false
  }
  pendingLine = encoder.encode(`${line}\n`)
  pendingPos = 0
  return true
}

self.onmessage = async (event) => {
  const data = event.data
  if (!data || data.type !== 'run') return
  written = 0
  resetStdin()
  try {
    await ensureToolchain()
    self.postMessage({ type: 'status', status: 'compiling' })
    const standard = C_STANDARDS.has(data.standard) ? data.standard : 'c++17'
    const binary = await compileSource(data.code || '', standard)
    if (!binary) {
      self.postMessage({ type: 'done', exitCode: 1, runMs: 0 })
      return
    }
    const module = await WebAssembly.compile(binary)
    self.postMessage({ type: 'status', status: 'running' })
    const start = performance.now()
    const exitCode = await executeWasm(module)
    self.postMessage({ type: 'done', exitCode, runMs: Math.round(performance.now() - start) })
  } catch (error) {
    const message = error && error.message ? error.message : String(error)
    let exitCode = 1
    if (error instanceof WebAssembly.RuntimeError) {
      exitCode = message.includes('unreachable') ? 134 : 139
      emit('stderr', exitCode === 134 ? '程序异常终止 (SIGABRT)。\n' : `运行时错误：${message}\n`)
    } else {
      emit('stderr', `${message}\n`)
    }
    self.postMessage({ type: 'done', exitCode, runMs: 0 })
  }
}

function emit(stream, text) {
  if (!text || written > MAX_OUTPUT_CHARS) return
  written += text.length
  if (written > MAX_OUTPUT_CHARS) {
    text = `\n[输出已截断，超过 ${MAX_OUTPUT_CHARS} 个字符]\n`
  }
  self.postMessage({ type: 'output', stream, text })
}

async function ensureToolchain() {
  if (toolchain) return
  if (!toolchainLoading) {
    toolchainLoading = (async () => {
      self.postMessage({ type: 'status', status: 'loading' })
      const mod = await import(CLANG_BASE + 'bundle.js')
      toolchain = mod
      return mod
    })()
  }
  await toolchainLoading
}

// 按行缓冲输出，避免把半行文本刷到控制台
function lineBuffered(stream) {
  const decoder = new TextDecoder()
  let pending = ''
  const write = (bytes) => {
    if (!bytes) return
    pending += decoder.decode(bytes, { stream: true })
    const end = pending.lastIndexOf('\n') + 1
    if (end > 0) {
      emit(stream, pending.slice(0, end))
      pending = pending.slice(end)
    }
  }
  write.end = () => {
    const rest = pending + decoder.decode()
    if (rest) emit(stream, rest)
  }
  return write
}

async function compileSource(code, standard) {
  const cpp = standard.startsWith('c++')
  const compiler = toolchain.commands[cpp ? 'clang++' : 'clang']
  const source = cpp ? 'main.cpp' : 'main.c'
  const init = cpp ? '__stdio_init.cpp' : '__stdio_init.c'
  const args = [
    // 本地 WASI libc++ 未提供 C++ 异常运行库。
    ...(cpp ? ['-fno-exceptions'] : []),
    `-std=${standard}`, '-O2', '-Wall', '-Wextra', '-fno-color-diagnostics',
    init, source, '-lm', '-o', 'main.wasm',
  ]
  // wasi-libc(musl) 不会在读取 stdin 前刷新 stdout，导致无换行提示语被缓冲。
  // 注入构造函数把 stdout 设为无缓冲，使 printf("prompt: ") 在 scanf 前即时显示。
  const stdioInit = `#include <stdio.h>
__attribute__((constructor)) static void __ide_unbuffer_stdout(void) {
    setvbuf(stdout, NULL, _IONBF, 0);
}
`
  let lastPercent = -1
  const stdout = lineBuffered('system')
  const stderr = lineBuffered('stderr')
  try {
    const output = await compiler(args, { [init]: stdioInit, [source]: code }, {
      stdout,
      stderr,
      decodeASCII: false,
      fetchProgress: (progress) => {
        if (progress && progress.totalLength) {
          const pct = Math.min(100, Math.floor((100 * progress.doneLength) / progress.totalLength))
          if (pct === lastPercent) return
          lastPercent = pct
          self.postMessage({ type: 'progress', percent: pct })
        }
      },
    })
    return output && output['main.wasm'] ? output['main.wasm'] : null
  } catch (error) {
    if (error instanceof toolchain.Exit) return null
    throw error
  } finally {
    stdout.end()
    stderr.end()
  }
}

async function executeWasm(module) {
  const wasi = createWasi({
    args: ['main'],
    write: (fd, text) => emit(fd === 2 ? 'stderr' : 'stdout', text),
  })
  const instance = await WebAssembly.instantiate(module, wasi.imports)
  return wasi.start(instance)
}

// ---------------------------------------------------------------------------
// 最小 WASI preview1 host：argv / stdin / stdout / stderr / 时钟 / 随机数 / exit。
// 参考 tiny-wasi-host（MIT）与 devtoolry/clang-in-browser（MIT）的实现思路。
// ---------------------------------------------------------------------------

const ESUCCESS = 0
const EBADF = 8
const EINVAL = 28
const ENOSYS = 52
const ESPIPE = 70

class WasiExit extends Error {
  constructor(code) {
    super(`exit(${code})`)
    this.code = code
  }
}

function createWasi({ args, write }) {
  let memory = null
  const decoders = { 1: new TextDecoder(), 2: new TextDecoder() }
  const argBytes = args.map((arg) => encoder.encode(`${arg}\0`))

  const view = () => new DataView(memory.buffer)
  const bytes = () => new Uint8Array(memory.buffer)

  function iovecs(ptr, count) {
    const dv = view()
    const list = []
    for (let i = 0; i < count; i += 1) {
      list.push([dv.getUint32(ptr + i * 8, true), dv.getUint32(ptr + i * 8 + 4, true)])
    }
    return list
  }

  function writeStrings(list, ptrs, buf) {
    const dv = view()
    let offset = buf
    list.forEach((item, i) => {
      dv.setUint32(ptrs + i * 4, offset, true)
      bytes().set(item, offset)
      offset += item.length
    })
    return ESUCCESS
  }

  const wasi = {
    args_sizes_get(countPtr, sizePtr) {
      view().setUint32(countPtr, argBytes.length, true)
      view().setUint32(sizePtr, argBytes.reduce((sum, item) => sum + item.length, 0), true)
      return ESUCCESS
    },
    args_get: (ptrs, buf) => writeStrings(argBytes, ptrs, buf),
    environ_sizes_get(countPtr, sizePtr) {
      view().setUint32(countPtr, 0, true)
      view().setUint32(sizePtr, 0, true)
      return ESUCCESS
    },
    environ_get: () => ESUCCESS,
    fd_write(fd, iovs, count, writtenPtr) {
      if (fd !== 1 && fd !== 2) return EBADF
      let written = 0
      for (const [ptr, len] of iovecs(iovs, count)) {
        write(fd, decoders[fd].decode(bytes().subarray(ptr, ptr + len), { stream: true }))
        written += len
      }
      view().setUint32(writtenPtr, written, true)
      return ESUCCESS
    },
    fd_read(fd, iovs, count, readPtr) {
      if (fd !== 0) return EBADF
      let read = 0
      for (const [ptr, len] of iovecs(iovs, count)) {
        if (len <= 0) continue
        if (!pendingLine || pendingPos >= pendingLine.length) {
          if (!refillStdin()) break
        }
        const chunk = pendingLine.subarray(pendingPos, Math.min(pendingPos + len, pendingLine.length))
        bytes().set(chunk, ptr)
        pendingPos += chunk.length
        read += chunk.length
        // 一行读完即返回，模拟终端按行读取，避免为填满缓冲而阻塞读取下一行
        if (read > 0) break
      }
      view().setUint32(readPtr, read, true)
      return ESUCCESS
    },
    fd_fdstat_get(fd, ptr) {
      if (fd > 2) return EBADF
      const dv = view()
      dv.setUint8(ptr, 2)
      dv.setUint16(ptr + 2, 0, true)
      dv.setBigUint64(ptr + 8, 0n, true)
      dv.setBigUint64(ptr + 16, 0n, true)
      return ESUCCESS
    },
    fd_close: (fd) => (fd <= 2 ? ESUCCESS : EBADF),
    fd_seek: (fd) => (fd <= 2 ? ESPIPE : EBADF),
    fd_prestat_get: () => EBADF,
    fd_prestat_dir_name: () => EBADF,
    clock_res_get(id, ptr) {
      view().setBigUint64(ptr, 1000n, true)
      return ESUCCESS
    },
    clock_time_get(id, _precision, ptr) {
      if (id > 3) return EINVAL
      const ns = id === 0 ? BigInt(Date.now()) * 1000000n : BigInt(Math.round(performance.now() * 1e6))
      view().setBigUint64(ptr, ns, true)
      return ESUCCESS
    },
    random_get(ptr, len) {
      for (let offset = 0; offset < len; offset += 65536) {
        crypto.getRandomValues(bytes().subarray(ptr + offset, ptr + Math.min(len, offset + 65536)))
      }
      return ESUCCESS
    },
    sched_yield: () => ESUCCESS,
    proc_exit(code) {
      throw new WasiExit(code)
    },
  }

  const imports = {
    wasi_snapshot_preview1: new Proxy(wasi, {
      get: (target, name) => (name in target ? target[name] : () => ENOSYS),
    }),
  }

  function start(instance) {
    memory = instance.exports.memory
    try {
      instance.exports._start()
      return 0
    } catch (error) {
      if (error instanceof WasiExit) return error.code
      throw error
    } finally {
      for (const fd of [1, 2]) {
        const rest = decoders[fd].decode()
        if (rest) write(fd, rest)
      }
    }
  }

  return { imports, start }
}
