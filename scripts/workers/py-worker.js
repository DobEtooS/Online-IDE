// Python 运行 Worker（经典 Worker，被复制到 public/pyodide/worker.js）。
// 使用本地化的 Pyodide（同目录），不在任何 CDN 上加载资源。
// 标准输入为交互式：input() 执行到读取处时，通过 SharedArrayBuffer + Atomics
// 与主线程同步等待用户输入，输入完成后继续执行。
'use strict'

/* global loadPyodide */
importScripts('./pyodide.js')

const STATE_REQUEST = 1
const STATE_DATA = 2
const STATE_EOF = 3
const STDIN_BUF_SIZE = 8192

let pyodide = null
let loading = null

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
  try {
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
  } catch (error) {
    self.postMessage({ type: 'output', stream: 'stderr', text: `[stdin bridge error] ${error && error.stack ? error.stack : error}\n` })
    return null
  }
}

stdinInit()

self.onmessage = (event) => {
  const data = event.data
  if (!data) return
  if (data.type === 'run') {
    run(data.code || '')
  }
}

const decoders = { stdout: new TextDecoder(), stderr: new TextDecoder() }

function emitOutput(stream, bytes) {
  self.postMessage({ type: 'output', stream, text: decoders[stream].decode(bytes, { stream: true }) })
}

function flushOutput() {
  for (const stream of ['stdout', 'stderr']) {
    const rest = decoders[stream].decode()
    if (rest) self.postMessage({ type: 'output', stream, text: rest })
  }
}

async function ensureLoaded() {
  if (pyodide) return pyodide
  if (!loading) {
    loading = (async () => {
      const base = self.location.href.replace(/worker\.js$/, '')
      self.postMessage({ type: 'status', status: 'loading' })
      const instance = await loadPyodide({ indexURL: base })
      // write 回调直接接收 Uint8Array，流式解码保证多字节字符与
      // input() 提示语都能在等待输入前即时显示
      instance.setStdout({
        write: (buffer) => {
          emitOutput('stdout', buffer)
          return buffer.length
        },
      })
      instance.setStderr({
        write: (buffer) => {
          emitOutput('stderr', buffer)
          return buffer.length
        },
      })
      self.postMessage({ type: 'status', status: 'ready' })
      return instance
    })()
  }
  pyodide = await loading
  return pyodide
}

async function run(code) {
  try {
    const py = await ensureLoaded()
    let eof = false
    py.setStdin({
      stdin: () => {
        if (!stdinAvailable || eof) return undefined
        const line = stdinReadLine()
        eof = line === null
        return eof ? undefined : line + "\n"
      },
      autoEOF: true,
    })
    self.postMessage({ type: 'status', status: 'running' })
    const start = performance.now()
    await py.runPythonAsync(code)
    flushOutput()
    self.postMessage({ type: 'done', exitCode: 0, runMs: Math.round(performance.now() - start) })
  } catch (error) {
    flushOutput()
    const message = error && error.message ? error.message : String(error)
    self.postMessage({ type: 'done', exitCode: 1, runMs: 0, error: message })
  }
}
