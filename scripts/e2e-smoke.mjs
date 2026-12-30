// 端到端冒烟测试：用 headless Chrome（CDP）驱动真实页面，验证三种语言的
// 编译/运行全链路，包括交互式输入与死循环停止。需要本机装有 Google Chrome。
//
// 用法：
//   npm run build && npm run serve          # 终端 1
//   node scripts/e2e-smoke.mjs              # 终端 2
//
// 依赖外部启动的 headless Chrome：
//   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
//     --headless=new --no-sandbox --remote-debugging-port=9222 \
//     --user-data-dir=/tmp/ide-e2e-profile --no-first-run --disable-gpu about:blank
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = process.env.BASE_URL || 'http://localhost:4173'
const DEBUG_PORT = process.env.DEBUG_PORT || '9222'
const SHOT_DIR = process.env.SHOT_DIR || '/tmp/ide-e2e-shots'

mkdirSync(SHOT_DIR, { recursive: true })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const browserIssues = []
const unexpectedRequests = new Set()
let activeLanguage = ''
const runtimePaths = { python: ['/pyodide/', '/runtimes/python-'], java: ['/cheerpj/', '/java/', '/runtimes/java-'], c: ['/clang/', '/clang-worker.js', '/runtimes/clang-'] }

class Cdp {
  constructor(wsUrl) {
    this.wsUrl = wsUrl
    this.nextId = 1
    this.pending = new Map()
  }

  static async create(url) {
    const targetUrl = `${BASE}${url}`
    const response = await fetch(
      `http://127.0.0.1:${DEBUG_PORT}/json/new?${encodeURIComponent(targetUrl)}`,
      { method: 'PUT' },
    )
    const target = await response.json()
    return new Cdp(target.webSocketDebuggerUrl)
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl)
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve
      this.ws.onerror = () => reject(new Error('WebSocket 连接失败'))
    })
    this.ws.onmessage = (event) => {
      const message = JSON.parse(event.data)
      if (message.id && this.pending.has(message.id)) {
        this.pending.get(message.id)(message)
        this.pending.delete(message.id)
      } else if (message.method === 'Network.requestWillBeSent') {
        const url = new URL(message.params.request.url)
        const runtime = Object.keys(runtimePaths).find(key => runtimePaths[key].some(path => url.pathname.startsWith(path)))
        if ((/^https?:$/.test(url.protocol) && url.origin !== new URL(BASE).origin) ||
            (runtime && runtime !== activeLanguage)) unexpectedRequests.add(url.href)
      } else if (message.method === 'Runtime.exceptionThrown') {
        const detail = message.params.exceptionDetails
        const text = detail.exception?.description || detail.text || '未知异常'
        browserIssues.push(`未捕获异常: ${text}`)
        console.error('[browser] 未捕获异常:', text)
      } else if (message.method === 'Runtime.consoleAPICalled') {
        const args = message.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' ')
        const type = message.params.type
        if (type === 'error' || type === 'warning') {
          browserIssues.push(`console.${type}: ${args}`)
          console.warn(`[browser:${type}]`, args.slice(0, 300))
        }
      }
    }
  }

  send(method, params = {}) {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`CDP ${method} 超时`))
      }, 30000)
      this.pending.set(id, (message) => {
        clearTimeout(timer)
        if (message.error) reject(new Error(`CDP ${method} 错误: ${message.error.message}`))
        else resolve(message.result)
      })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  async eval(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })
    if (result.exceptionDetails) {
      const text =
        result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'eval 异常'
      throw new Error(`页面执行失败: ${text.slice(0, 300)}`)
    }
    return result.result ? result.result.value : undefined
  }

  async waitFor(expression, timeoutMs, intervalMs = 400) {
    const deadline = Date.now() + timeoutMs
    let last = undefined
    while (Date.now() < deadline) {
      last = await this.eval(expression)
      if (last) return last
      await sleep(intervalMs)
    }
    throw new Error(`等待超时 (${Math.round(timeoutMs / 1000)}s): ${expression}（最后值: ${JSON.stringify(last)}）`)
  }

  async navigate(path) {
    await this.send('Page.navigate', { url: `${BASE}${path}` })
    await this.waitFor(`document.readyState === 'complete'`, 15000)
  }

  async screenshot(name) {
    const result = await this.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(`${SHOT_DIR}/${name}.png`, Buffer.from(result.data, 'base64'))
    console.log(`  截图: ${SHOT_DIR}/${name}.png`)
  }

  async close() {
    try {
      this.ws.close()
    } catch {
      // 忽略
    }
  }
}

// ---------------------------------------------------------------------------

const clickByText = (text, nth = 0) =>
  `(() => {
    const buttons = Array.from(document.querySelectorAll('button')).filter(
      (button) => button.textContent.trim() === '${text}',
    )
    if (!buttons[${nth}]) return false
    buttons[${nth}].click()
    return true
  })()`

const statusTextJs = `(document.querySelector('.status-row .text-caption')?.textContent || '').trim()`
const consoleTextJs = `Array.from(document.querySelectorAll('.console-line')).map((el) => el.textContent).join('')`
const runEnabledJs = `(() => {
  const button = Array.from(document.querySelectorAll('button')).find((b) => b.textContent.trim() === '运行')
  return !!button && !button.disabled
})()`

async function waitSelectPage(cdp) {
  await cdp.waitFor(
    `document.querySelectorAll('[data-language]').length === 3`,
    15000,
  )
}

async function chooseLanguage(cdp, cardIndex, path) {
  await cdp.eval(`document.querySelectorAll('[data-language]')[${cardIndex}].click()`)
  await cdp.waitFor(`location.pathname === '/' && location.hash === '#${path}'`, 15000)
  await cdp.waitFor(runEnabledJs, 30000)
  await sleep(250)
  activeLanguage = path.split('/').pop()
  console.log(`  已进入 ${path}`)
}

async function switchLanguage(cdp) {
  activeLanguage = ''
  await cdp.waitFor(clickByText('切换语言'), 5000)
  await waitSelectPage(cdp)
}

async function setInputAndSend(cdp, value) {
  await cdp.waitFor("document.activeElement.matches('.terminal-input')", 5000)
  await cdp.send('Input.insertText', { text: value })
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
}

function check(name, condition, detail = '') {
  if (condition) {
    console.log(`PASS ${name}${detail ? ` — ${detail}` : ''}`)
    return true
  }
  console.error(`FAIL ${name}${detail ? ` — ${detail}` : ''}`)
  return false
}

// ---------------------------------------------------------------------------

async function testPython(cdp) {
  console.log('\n== 测试 Python（交互式输入） ==')
  const source = `print("Hello, World!")
name = input("请输入你的名字: ")
print("你好,", name)
print(input("再输入一次: "))
`
  await cdp.navigate('/')
  await waitSelectPage(cdp)
  await cdp.screenshot('select')
  await cdp.eval(`localStorage.setItem('ide.code.python', ${JSON.stringify(source)}); true`)
  await chooseLanguage(cdp, 0, '/ide/python')

  await cdp.waitFor(clickByText('运行'), 5000)
  await cdp.waitFor(`!!document.querySelector('.terminal-input')`, 60000)
  console.log('  程序已请求输入')
  await setInputAndSend(cdp, '王五')
  await cdp.waitFor(`(${consoleTextJs}).includes('再输入一次')`, 5000)
  await setInputAndSend(cdp, 'abc')
  await cdp.waitFor(`(${statusTextJs}).includes('执行完成')`, 60000)
  const output = await cdp.eval(consoleTextJs)
  await cdp.screenshot('python')
  let ok = check('Python 输出 Hello World', output.includes('Hello, World!'), '')
  ok = check('Python 交互式输入', output.includes('请输入你的名字: 王五\n你好, 王五\n再输入一次: abc\nabc'), '') && ok
  await cdp.waitFor(clickByText('运行'), 5000)
  await cdp.waitFor("document.activeElement.matches('.terminal-input')", 10000)
  await cdp.waitFor(clickByText('结束输入'), 5000)
  await cdp.waitFor(`(${consoleTextJs}).includes('EOFError')`, 5000)
  return check('Python 再次运行并结束输入', true) && ok
}

async function testCpp(cdp) {
  const source = `#include <iostream>
#include <string>
using namespace std;

int main() {
    string name;
    int a, b;
    cout << "姓名: ";
    cin >> name;
    cout << "两个数: ";
    cin >> a >> b;
    cout << name << ": " << a + b << endl;
}`
  await switchLanguage(cdp)
  await cdp.eval(`localStorage.removeItem('ide.clang.standard'); localStorage.removeItem('ide.filename.c'); localStorage.setItem('ide.code.c', ${JSON.stringify(source)})`)
  await chooseLanguage(cdp, 2, '/ide/c')
  await cdp.waitFor("document.querySelector('.standard-button')?.innerText.trim() === 'C++17'", 4000)
  await cdp.screenshot('cpp-editor')
  await cdp.waitFor(clickByText('运行'), 5000)
  await cdp.waitFor("!!document.querySelector('.terminal-input') || " + runEnabledJs, 120000)
  if (await cdp.eval(runEnabledJs)) throw Error(await cdp.eval(consoleTextJs))
  await setInputAndSend(cdp, '小橘')
  await cdp.waitFor(`(${consoleTextJs}).includes('两个数: ')`, 5000)
  await setInputAndSend(cdp, '16 26')
  await cdp.waitFor(`(${statusTextJs}).includes('执行完成')`, 10000)
  await cdp.screenshot('cpp')
  const output = await cdp.eval(consoleTextJs)
  return check('C++ iostream / cin / cout', output.includes('姓名: 小橘\n两个数: 16 26\n小橘: 42'), output)
}

async function testC(cdp) {
  console.log('\n== 测试 C（编译运行 + 交互式输入） ==')
  const source = `#include <stdio.h>

int main(void) {
    char name[64];
    int a, b;
    printf("请输入姓名: ");
    scanf("%63s", name);
    printf("请输入两个整数: ");
    scanf("%d %d", &a, &b);
    printf("%s, %d + %d = %d\\n", name, a, b, a + b);
    return 0;
}
`
  await switchLanguage(cdp)
  await cdp.eval(`localStorage.setItem('ide.filename.c', 'main.c'); localStorage.removeItem('ide.clang.standard'); localStorage.setItem('ide.code.c', ${JSON.stringify(source)}); true`)
  await chooseLanguage(cdp, 2, '/ide/c')

  await cdp.waitFor(clickByText('运行'), 5000)
  await cdp.waitFor(`!!document.querySelector('.terminal-input')`, 180000)
  console.log('  程序已请求输入（第 1 次）')
  await cdp.screenshot('c-prompt')
  await setInputAndSend(cdp, 'Ada')
  await cdp.waitFor(`(${consoleTextJs}).includes('请输入两个整数')`, 30000)
  console.log('  程序已请求输入（第 2 次）')
  await setInputAndSend(cdp, '14 28')
  await cdp.waitFor(`(${statusTextJs}).includes('执行完成')`, 60000)
  const output = await cdp.eval(consoleTextJs)
  await cdp.screenshot('c')
  return check('C 交互式输入与计算', output.includes('请输入姓名: Ada\n请输入两个整数: 14 28\nAda, 14 + 28 = 42'), output.slice(-80).replace(/\n/g, ' | '))
}

async function testJavaHello(cdp) {
  console.log('\n== 测试 Java 编译运行 ==')
  await switchLanguage(cdp)
  await cdp.eval("localStorage.removeItem('ide.code.java'); localStorage.removeItem('ide.project.java')")
  await chooseLanguage(cdp, 1, '/ide/java')



  await cdp.waitFor(clickByText('运行'), 5000)
  await cdp.waitFor("!!document.querySelector('.preparation')", 10000, 100)
  await sleep(350)
  await cdp.screenshot('java-loading')
  await cdp.waitFor(`(${statusTextJs}).includes('执行完成')`, 90000)
  await cdp.waitFor("!document.querySelector('.preparation')", 3000)
  const output = await cdp.eval(consoleTextJs)
  await cdp.screenshot('java-hello')
  let ok = check('Java 编译并运行 Hello World', output.includes('Hello, World!'), '')
  ok = check('Java 输出运行时说明', output.includes('CheerpJ'), '') && ok
  return ok
}

async function testJavaFiles(cdp) {
  await cdp.eval('window.confirm = () => true')
  await cdp.waitFor(clickByText('示例'), 5000)
  await cdp.waitFor(`(() => {
    const item = [...document.querySelectorAll('.v-list-item')].find(el => el.textContent.includes('继承与多态'))
    item?.click()
    return !!item
  })()`, 5000)
  await cdp.waitFor(clickByText('Dog.java'), 5000)
  await cdp.waitFor(clickByText('运行'), 5000)
  await cdp.waitFor(`(${statusTextJs}).includes('执行完成')`, 60000)
  const output = await cdp.eval(consoleTextJs)
  await cdp.screenshot('java-files')
  await cdp.eval('location.reload()')
  await sleep(500)
  await cdp.waitFor(`document.querySelector('.java-tabs .selected')?.textContent === 'Dog.java'`, 15000)
  for (const [action, name, submit] of [['新建 Java 文件', 'Bird', '新建'], ['重命名文件', 'Duck', '保存']]) {
    await cdp.eval(`document.querySelector('button[title="${action}"]').click()`)
    await cdp.waitFor(`!!document.querySelector('.v-dialog input')`, 5000)
    await cdp.eval(`(() => {
      const input = document.querySelector('.v-dialog input')
      input.value = '${name}'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    await cdp.waitFor(clickByText(submit), 5000)
    await cdp.waitFor(`document.querySelector('.java-tabs .selected')?.textContent === '${name}.java'`, 5000)
    await sleep(350)
  }
  await cdp.eval(`document.querySelector('button[title="删除文件"]').click()`)
  await cdp.waitFor(clickByText('删除'), 5000)
  await cdp.waitFor(`document.querySelectorAll('.java-tabs .files button').length === 4`, 5000)
  await cdp.eval(`(() => {
    const picker = document.querySelector('input[type=file]')
    const transfer = new DataTransfer()
    for (const name of ['Bird', 'Duck']) {
      transfer.items.add(new File(['public class ' + name + ' {}'], name + '.java'))
    }
    picker.files = transfer.files
    picker.dispatchEvent(new Event('change'))
  })()`)
  await cdp.waitFor(`document.querySelectorAll('.java-tabs .files button').length === 6`, 5000)
  return check('Java 多文件继承、多态与标签恢复', output.includes('汪汪！\n喵喵！'), output)
}

async function testEditor(cdp) {
  await cdp.eval(`document.querySelector('.font-value').click()`)
  await cdp.waitFor(clickByText('A+'), 5000)
  await cdp.waitFor(`getComputedStyle(document.querySelector('.cm-editor')).fontSize === '16px'`, 3000)
  await cdp.eval(`Array.from(document.querySelectorAll('.cm-content')).find(el=>el.offsetWidth).focus(); document.execCommand('selectAll')`)
  await cdp.send('Input.insertText', { text: 'sout' })
  await cdp.waitFor(`document.querySelector('.cm-tooltip-autocomplete')?.textContent.includes('sout')`, 4000)
  await sleep(150)
  await cdp.send('Input.dispatchKeyEvent', { type:'keyDown', key:'Tab', code:'Tab', windowsVirtualKeyCode:9 })
  await cdp.send('Input.dispatchKeyEvent', { type:'keyUp', key:'Tab', code:'Tab', windowsVirtualKeyCode:9 })
  await cdp.waitFor(`Array.from(document.querySelectorAll('.cm-content')).find(el=>el.offsetWidth).textContent.includes('System.out.println();')`, 3000)
  await cdp.eval(`document.execCommand('selectAll')`)
  await cdp.send('Input.insertText', { text: 'System.out.' })
  await cdp.waitFor(`document.querySelector('.cm-tooltip-autocomplete')?.textContent.includes('println')`, 4000)
  await cdp.screenshot('editor-completion')
  await cdp.eval(`document.execCommand('selectAll')`)
  await cdp.send('Input.insertText', { text: 'Ani' })
  await cdp.waitFor(`document.querySelector('.cm-tooltip-autocomplete')?.textContent.includes('Animal')`, 4000)
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await cdp.waitFor(`!document.querySelector('.cm-tooltip-autocomplete')`, 3000)
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: 2, key: ' ', code: 'Space', windowsVirtualKeyCode: 32 })
  await cdp.waitFor(`document.querySelector('.cm-tooltip-autocomplete')?.textContent.includes('Animal')`, 3000)
  await cdp.waitFor(clickByText('16px'), 3000)
  return check('字号及补全', true)
}

async function setJavaSource(cdp, source) {
  await cdp.eval(`(() => {
    const editor = document.querySelector('.cm-content')
    editor.focus()
    document.execCommand('selectAll')
    document.execCommand('insertText', false, ${JSON.stringify(source)})
  })()`)
  await sleep(250)
}

async function testJavaInput(cdp) {
  console.log('\n== 测试 Java 交互式输入 ==')
  const source = `import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner scanner = new Scanner(System.in);
        System.out.print("请输入姓名: ");
        String name = scanner.nextLine();
        System.out.print("请输入年龄: ");
        int age = scanner.nextInt();
        System.out.println(name + "，" + age + " 岁，你好！");
    }
}`
  await setJavaSource(cdp, source)

  await cdp.waitFor(clickByText('运行'), 5000)
  await cdp.waitFor(`!!document.querySelector('.terminal-input')`, 60000)
  console.log('  程序已请求输入（第 1 次）')
  await setInputAndSend(cdp, '张三')

  await cdp.waitFor(`(${consoleTextJs}).includes('请输入年龄')`, 30000)
  console.log('  程序已请求输入（第 2 次）')
  await setInputAndSend(cdp, '25')

  await cdp.waitFor(`(${statusTextJs}).includes('执行完成')`, 60000)
  const output = await cdp.eval(consoleTextJs)
  await cdp.screenshot('java-input')
  return check('Java 交互式输入回显', output.includes('请输入姓名: 张三\n请输入年龄: 25\n张三，25 岁，你好！'), output.slice(-80).replace(/\n/g, ' | '))
}

async function testJavaStop(cdp) {
  console.log('\n== 测试 Java 死循环停止（LoopGuard） ==')
  const source = `public class Main {
    public static void main(String[] args) {
        int counter = 0;
        while (true) {
            counter++;
        }
    }
}`
  await setJavaSource(cdp, source)

  await cdp.waitFor(clickByText('运行'), 5000)
  await cdp.waitFor(`(${statusTextJs}).includes('正在运行')`, 30000)
  console.log('  死循环程序已在运行（页面未冻结，LoopGuard 生效）')
  await cdp.waitFor(clickByText('停止'), 5000)
  await cdp.waitFor(`(${statusTextJs}).includes('程序已停止')`, 30000)
  await cdp.screenshot('java-stop')
  return check('Java 死循环可停止', true)
}

async function testCompileError(cdp) {
  console.log('\n== 测试 Java 编译错误诊断 ==')
  const source = `public class Main {
    public static void main(String[] args) {
        System.out.println("broken"  // 缺少分号与括号
    }
}`
  await setJavaSource(cdp, source)

  await cdp.waitFor(clickByText('运行'), 5000)
  await cdp.waitFor(`(${statusTextJs}).includes('编译失败')`, 60000)
  const output = await cdp.eval(consoleTextJs)
  await cdp.screenshot('java-error')
  return check(
    'Java 编译错误提示行号',
    /Main\.java:\d+:\d+:/.test(output),
    output.slice(-160).replace(/\n/g, ' | '),
  )
}

// ---------------------------------------------------------------------------

async function main() {
  const results = []
  const cdp = await Cdp.create('/')
  await cdp.connect()
  try {
    await cdp.send('Network.enable')
    await cdp.send('Page.enable')
    await cdp.send('Runtime.enable')

    results.push(['Python 交互式输入', await testPython(cdp)])
    results.push(['C++ 输入输出', await testCpp(cdp)])
    results.push(['C 编译运行与交互式输入', await testC(cdp)])
    results.push(['Java 编译运行', await testJavaHello(cdp)])
    results.push(['Java 交互式输入', await testJavaInput(cdp)])
    results.push(['Java 死循环停止', await testJavaStop(cdp)])
    results.push(['Java 编译错误诊断', await testCompileError(cdp)])
    results.push(['Java 多文件', await testJavaFiles(cdp)])
    results.push(['字号及补全', await testEditor(cdp)])
    results.push(['同源资源和按需加载', check('网络请求', !unexpectedRequests.size, [...unexpectedRequests].join(', '))])
  } catch (error) {
    results.push(['完整执行', false])
    console.error('\n测试中断:', error.message)
    try {
      await cdp.screenshot('failure')
    } catch {
      // 忽略
    }
  } finally {
    await cdp.close()
  }

  console.log('\n== 结果汇总 ==')
  let failed = 0
  for (const [name, ok] of results) {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`)
    if (!ok) failed += 1
  }
  if (browserIssues.length) {
    console.log('\n浏览器控制台问题（可能不影响功能）:')
    for (const issue of browserIssues) console.log(`  - ${issue.slice(0, 200)}`)
  }
  process.exit(failed > 0 ? 1 : 0)
}

main()
