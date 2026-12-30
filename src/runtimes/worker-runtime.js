// 基于 Web Worker 的运行时封装（Python / C 共用）。
// 交互式输入：Worker 通过 SharedArrayBuffer + Atomics 同步等待，
// 主线程收到 input-request 后激活终端，提交后唤醒 Worker 继续执行。
// 看门狗在 Worker 报告“开始执行”后启动；等待输入期间暂停计时，
// 提交输入后重新计时；超时或停止都会终止并重建 Worker。
export function createWorkerRuntime(workerUrl, handlers, timeoutMs = 10000) {
  let worker = null
  let watchdog = null
  let running = false
  let stdinCtrl = null
  let stdinBuf = null

  const STATE_DATA = 2
  const STATE_EOF = 3

  function spawn() {
    const w = new Worker(workerUrl)
    w.onmessage = (event) => {
      if (worker !== w) return
      const data = event.data || {}
      switch (data.type) {
        case 'status':
          handlers.onStatus?.(data.status)
          if (data.status === 'running') armWatchdog()
          break
        case 'progress':
          handlers.onProgress?.(data.percent)
          break
        case 'output':
          handlers.onOutput?.(data.stream, data.text)
          break
        case 'input-request':
          stdinCtrl = new Int32Array(data.sab, 0, 4)
          stdinBuf = new Uint8Array(data.sab, 16)
          clearWatchdog()
          handlers.onInputRequest?.()
          break
        case 'input-unavailable':
          handlers.onEvent?.('input-unavailable', {})
          break
        case 'done':
          clearWatchdog()
          running = false
          stdinCtrl = null
          stdinBuf = null
          handlers.onDone?.(data)
          break
        default:
          break
      }
    }
    w.onerror = (event) => {
      if (worker !== w) return
      worker = null
      clearWatchdog()
      running = false
      handlers.onDone?.({ exitCode: 1, runMs: 0, error: `Worker 错误：${event.message || '未知错误'}` })
    }
    worker = w
  }

  function armWatchdog() {
    clearWatchdog()
    if (timeoutMs > 0) {
      watchdog = setTimeout(() => {
        const w = worker
        worker = null
        running = false
        w.terminate()
        handlers.onDone?.({
          exitCode: 124,
          runMs: 0,
          error: `执行超时（超过 ${Math.round(timeoutMs / 1000)} 秒），已强制终止`,
        })
      }, timeoutMs)
    }
  }

  function clearWatchdog() {
    if (watchdog) {
      clearTimeout(watchdog)
      watchdog = null
    }
  }

  function deliverInput(marker, line) {
    if (!stdinCtrl) return
    if (marker === STATE_EOF || line === null) {
      stdinCtrl[1] = -1
      Atomics.store(stdinCtrl, 0, marker)
    } else {
      const bytes = new TextEncoder().encode(String(line))
      const len = Math.min(bytes.length, stdinBuf.length)
      stdinBuf.set(bytes.subarray(0, len))
      stdinCtrl[1] = len
      Atomics.store(stdinCtrl, 0, STATE_DATA)
    }
    Atomics.notify(stdinCtrl, 0)
    stdinCtrl = null
    stdinBuf = null
    // 输入已交付，恢复看门狗计时
    if (running) armWatchdog()
  }

  return {
    get busy() {
      return running
    },

    run(code, options = {}) {
      clearWatchdog()
      running = true
      if (!worker) spawn()
      worker.postMessage({ type: 'run', code, ...options })
    },

    submitInput(line) {
      deliverInput(STATE_DATA, line)
    },

    endInput() {
      deliverInput(STATE_EOF, null)
    },

    stop() {
      clearWatchdog()
      running = false
      if (worker) {
        worker.terminate()
        worker = null
        handlers.onDone?.({ exitCode: 130, runMs: 0, error: '程序已被用户停止' })
      }
    },

    destroy() {
      clearWatchdog()
      running = false
      if (worker) {
        worker.terminate()
        worker = null
      }
    },
  }
}
