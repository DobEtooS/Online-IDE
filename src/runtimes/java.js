// Java 运行时：本地 CheerpJ 3 + ide.Bridge 桥接进程（public/java/ide-bridge.jar）。
// CheerpJ 运行在页面主线程，通过 cheerpjInit 注册的 JS natives 与桥接进程通信：
//   - 桥接进程常驻，接收 compile / run 命令；
//   - 输出通过 Java_ide_Bridge_write 转发到页面；
//   - 交互式输入通过 Java_ide_Bridge_readLine 逐行索取；
//   - 编译期注入的 ide.Guard.tick 让忙循环周期性让出主线程，支持“停止”。
import { SEPARATOR, EOF_TOKEN, STOP_TOKEN, b64encode } from './shared.js'

import { runtimes } from './paths.js'

const javaDir = '/app' + runtimes.java + '/java'
const CLASSPATH = `${javaDir}/ide-bridge.jar:${javaDir}/tools.jar`

export function createJavaRuntime(handlers) {
  const state = {
    readyPromise: null,
    alive: false,
    busy: false,
    stopRequested: false,
    queued: [],
    commandWaiter: null,
    pending: null,
    readySignal: null,
    inputResolver: null,
    lastYield: 0,
    buildCounter: 0,
  }

  const natives = {
    Java_ide_Bridge_nextCommand() {
      if (state.queued.length) return state.queued.shift()
      return new Promise((resolve) => {
        state.commandWaiter = resolve
      })
    },

    async Java_ide_Bridge_write(_lib, stream, text) {
      handlers.onOutput(stream, text)
      if (state.stopRequested) return 1
      const now = performance.now()
      if (now - state.lastYield > 16) {
        state.lastYield = now
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
      return state.stopRequested ? 1 : 0
    },

    async Java_ide_Guard_pause() {
      await new Promise((resolve) => setTimeout(resolve, 0))
      return state.stopRequested ? 1 : 0
    },

    Java_ide_Bridge_emit(_lib, type, json) {
      let payload = {}
      try {
        payload = JSON.parse(json)
      } catch {
        payload = {}
      }
      if (type === 'ready') {
        state.readySignal?.(payload)
      } else if (type === 'compiled' || type === 'exited' || type === 'failed') {
        const pending = state.pending
        state.pending = null
        if (type === 'failed') pending?.reject(new Error(payload.message))
        else pending?.resolve(payload)
      } else {
        handlers.onEvent?.(type, payload)
      }
    },

    Java_ide_Bridge_readLine() {
      if (state.stopRequested) return STOP_TOKEN
      return new Promise((resolve) => {
        state.inputResolver = resolve
        handlers.onInputRequest?.()
      })
    },
  }

  function init() {
    if (!state.readyPromise) {
      state.readyPromise = (async () => {
        if (typeof window.cheerpjInit !== 'function') {
          await new Promise((resolve, reject) => {
            const script = document.createElement('script')
            script.src = runtimes.java + '/cheerpj/loader.js'
            script.onload = resolve
            script.onerror = () => reject(new Error('无法加载本地 Java 环境，请刷新重试'))
            document.head.append(script)
          })
        }
        await window.cheerpjInit({ version: 8, status: 'none', natives })
        const bridgeReady = new Promise((resolve) => {
          state.readySignal = resolve
        })
        const bridgeExit = window.cheerpjRunMain('ide.Bridge', CLASSPATH)
        await Promise.race([
          bridgeReady,
          bridgeExit.then(
            () => {
              throw new Error('Java 运行桥接意外退出')
            },
            () => {
              throw new Error('Java 运行桥接启动失败')
            },
          ),
        ])
        state.alive = true
      })()
      state.readyPromise.catch(() => {})
    }
    return state.readyPromise
  }

  // 桥接进程一次只处理一条命令：所有命令走串行队列，
  let commandChain = Promise.resolve()

  function send(...parts) {
    const result = commandChain.then(
      () =>
        new Promise((resolve, reject) => {
          state.pending = { resolve, reject }
          const command = parts.join(SEPARATOR)
          if (state.commandWaiter) {
            const deliver = state.commandWaiter
            state.commandWaiter = null
            deliver(command)
          } else {
            state.queued.push(command)
          }
        }),
    )
    commandChain = result.then(
      () => {},
      () => {},
    )
    return result
  }

  async function compileAndRun(files, mainClass) {
    if (state.busy) throw new Error('已有程序在运行中')
    state.busy = true
    state.stopRequested = false
    try {
      if (!state.alive) handlers.onStatus('loading')
      await init()
      if (state.stopRequested) return { compiled: null }
      handlers.onStatus('compiling')
      const buildDir = `/files/build/${Date.now()}-${state.buildCounter++}`
      const sources = files.flatMap(({ name, text }) => [name, b64encode(text)])
      const compiled = await send('compile', buildDir, ...sources)
      if (!compiled.success || state.stopRequested) return { compiled, result: null }
      handlers.onStatus?.('running')
      const result = await send('run', compiled.classDir, mainClass)
      return { compiled, result }
    } finally {
      state.busy = false
      state.inputResolver = null
    }
  }

  return {
    init,
    compileAndRun,

    get busy() {
      return state.busy
    },

    get ready() {
      return state.alive
    },

    submitInput(line) {
      if (state.inputResolver) {
        const resolve = state.inputResolver
        state.inputResolver = null
        resolve(state.stopRequested ? STOP_TOKEN : line)
      }
    },

    endInput() {
      if (state.inputResolver) {
        const resolve = state.inputResolver
        state.inputResolver = null
        resolve(EOF_TOKEN)
      }
    },

    stop() {
      state.stopRequested = true
      if (state.inputResolver) {
        const resolve = state.inputResolver
        state.inputResolver = null
        resolve(STOP_TOKEN)
      }
    },
  }
}
