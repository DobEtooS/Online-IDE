<script setup>
import { mdiCheck, mdiChevronDown, mdiConsole, mdiContentCopy, mdiDownload, mdiEraser, mdiLanguageC, mdiLightbulbOnOutline, mdiPlay, mdiRestore, mdiStop, mdiSwapHorizontal, mdiWeatherNight, mdiWeatherSunny } from '@mdi/js'
import { strToU8, zipSync } from 'fflate'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useTheme } from 'vuetify'
import RuntimePreparation from '../components/RuntimePreparation.vue'
import OpenFile from '../components/OpenFile.vue'
import IdeBrand from '../components/IdeBrand.vue'
import PaneDivider from '../components/PaneDivider.vue'
import JavaTabs from '../components/JavaTabs.vue'
import { entryClass, inferredName, javaName, newProject, projectKey, readProject, importJava } from '../javaProject'
import CodeEditor from '../components/CodeEditor.vue'
import OutputConsole from '../components/OutputConsole.vue'
import { DEFAULT_CODE, getLanguage } from '../languages'
import { EXAMPLES } from '../examples'
import { createWorkerRuntime } from '../runtimes/worker-runtime'
import { runtimes } from '../runtimes/paths.js'
import { createJavaRuntime } from '../runtimes/java'

const props = defineProps({
  toggleTheme: { type: Function, default: null },
})

const route = useRoute()
const router = useRouter()
const theme = useTheme()

const language = getLanguage(route.params.lang)
const isJava = language.id === 'java'
const isPython = language.id === 'python'
const editorRatio = ref(1.4 / 2.4)
const fontKey = 'ide.editor.fontSize'
const initialSize = Number(localStorage.getItem(fontKey))
const fontSize = ref(initialSize >= 10 && initialSize <= 40 ? initialSize : 14)

function resizeCode(delta) {
  fontSize.value = delta ? Math.min(40, Math.max(10, fontSize.value + delta)) : 14
  try {
    localStorage.setItem(fontKey, String(fontSize.value))
  } catch {
    snackbarText.value = '无法保存字号设置'
  }
}

function zoomShortcut(event) {
  if (!(event.metaKey || event.ctrlKey) || event.altKey || !event.target.closest('.cm-editor')) return
  const delta = { '=': 2, '+': 2, '-': -2, '0': 0 }[event.key]
  if (delta === undefined) return
  event.preventDefault()
  resizeCode(delta)
}

const project = ref(isJava ? readProject() : null)
const activeFile = computed(() => project.value.files[project.value.active])
const code = isJava ? computed(() => activeFile.value.text) : ref('')
if (isJava) watch(code, text => {
  if (project.value.autoName) activeFile.value.name = inferredName(text)
})
const isClang = language.id === 'c'
const standards = ['c++11', 'c++14', 'c++17', 'c++20', 'c++23', 'c89', 'c99', 'c11', 'c17', 'c23']
const initialStandard = name => name?.endsWith('.c') ? 'c17' : 'c++17'
const cStandard = ref('c++17')
const isC = computed(() => isClang && !cStandard.value.startsWith('c++'))
const currentLanguage = computed(() => isC.value
  ? { ...language, name: 'C', icon: mdiLanguageC }
  : language)

const outputLines = ref([])
const statusText = ref('就绪 · 首次运行时加载环境')
const statusKind = ref('idle')
const busy = ref(false)
const progress = ref(0)
const showProgress = ref(false)
const inputPromptVisible = ref(false)
const snackbarText = ref('')

const dark = computed(() => theme.global.current.value.dark)
const importedName = ref(localStorage.getItem(`ide.filename.${language.id}`))
const fileName = computed(() => {
  if (isJava) return activeFile.value.name
  if (!isClang) return importedName.value || language.fileName
  const name = importedName.value || language.fileName
  if (isC.value === name.endsWith('.c')) return name
  return name.replace(/\.[^.]+$/, isC.value ? '.c' : '.cpp')
})
const examples = computed(() => EXAMPLES[language.id] || [])

const derivedMainClass = computed(() => entryClass(project.value.files))
const effectiveMainClass = computed(() => project.value.main.trim() || derivedMainClass.value)

let runtime = null
let saveTimer = null

// ---------------------------------------------------------------- console

function clearOutput() {
  outputLines.value = []
}

function append(stream, text) {
  if (text == null || text === '') return
  outputLines.value.push({ stream, text })
}

function handleStatus(status) {
  if (status === 'loading') {
    statusText.value = isJava ? '正在启动 Java 虚拟机' : isPython ? '正在加载 Python 解释器' : '正在加载 Clang'
    statusKind.value = 'loading'
    showProgress.value = true
  } else if (status === 'compiling') {
    statusText.value = '正在编译代码'
    statusKind.value = 'loading'
    showProgress.value = true
  } else if (status === 'running') {
    statusText.value = '正在运行'
    statusKind.value = 'running'
    showProgress.value = false
  } else if (status === 'ready') {
    statusText.value = '运行时就绪'
    statusKind.value = 'idle'
    showProgress.value = false
  }
}

function renderException(ex) {
  if (!ex) return
  append('stderr', `${ex.type}: ${ex.message || ''}\n`)
  if (Array.isArray(ex.frames)) {
    for (const frame of ex.frames) {
      append('stderr', `  at ${frame.className}.${frame.method}(${frame.file || 'Unknown Source'}:${frame.line})\n`)
    }
  }
  if (ex.cause) {
    append('stderr', '由以下异常引起:\n')
    renderException(ex.cause)
  }
}

function handleDone(result) {
  busy.value = false
  showProgress.value = false
  inputPromptVisible.value = false
  progress.value = 0
  if (result.error) append('stderr', `${result.error}\n`)
  const exitCode = result.exitCode ?? 0
  if (exitCode === 0) {
    statusText.value = `执行完成，耗时 ${result.runMs ?? 0} ms`
    statusKind.value = 'done'
  } else if (exitCode === 130) {
    statusText.value = '程序已停止'
    statusKind.value = 'error'
  } else if (exitCode === 124) {
    statusText.value = '执行超时，已强制终止'
    statusKind.value = 'error'
  } else {
    statusText.value = `退出码 ${exitCode}，耗时 ${result.runMs ?? 0} ms`
    statusKind.value = 'error'
  }
}

function handleJavaResult(result) {
  busy.value = false
  showProgress.value = false
  inputPromptVisible.value = false
  const codeNumber = Number(result.code)
  switch (result.status) {
    case 'completed':
      statusText.value = `执行完成，耗时 ${result.millis} ms`
      statusKind.value = 'done'
      break
    case 'exit':
      statusText.value = `程序调用了 System.exit(${codeNumber})，耗时 ${result.millis} ms`
      statusKind.value = codeNumber === 0 ? 'done' : 'error'
      break
    case 'stopped':
      statusText.value = '程序已停止'
      statusKind.value = 'error'
      break
    case 'exception':
      if (result.exception) renderException(result.exception)
      statusText.value = `运行时异常，耗时 ${result.millis} ms`
      statusKind.value = 'error'
      break
    default:
      statusText.value = `退出码 ${codeNumber}`
      statusKind.value = 'error'
  }
}

function handleEvent(type, payload) {
  if (type === 'error' && payload && payload.message) {
    append('stderr', `${payload.message}\n`)
  } else if (type === 'input-unavailable') {
    append(
      'system',
      '当前环境未启用跨域隔离（COOP/COEP），交互式输入不可用。请使用 npm run dev 或 npm run serve 启动本项目。\n',
    )
  }
}

// ------------------------------------------------------------------ run

async function run() {
  if (busy.value || !runtime) return
  clearOutput()
  busy.value = true
  inputPromptVisible.value = false
  progress.value = 0
  handleStatus('loading')

  if (isJava) {
    try {
      const { compiled, result } = await runtime.compileAndRun(
        project.value.files.map(({ name, text }) => ({ name, text })),
        effectiveMainClass.value,
      )
      if (!compiled || (compiled.success && !result)) {
        handleDone({ exitCode: 130 })
        return
      }
      if (!compiled.success) {
        busy.value = false
        showProgress.value = false
        statusText.value = `编译失败，共 ${compiled.diagnostics.length} 条诊断`
        statusKind.value = 'error'
        for (const diagnostic of compiled.diagnostics) {
          const label = diagnostic.severity === 'ERROR' ? '错误' : '警告'
          append(
            'stderr',
            `${diagnostic.file || fileName.value}:${diagnostic.line}:${diagnostic.column}: ${label}: ${diagnostic.message}\n`,
          )
        }
        return
      }
      handleJavaResult(result)
    } catch (error) {
      busy.value = false
      showProgress.value = false
      inputPromptVisible.value = false
      statusText.value = '运行失败'
      statusKind.value = 'error'
      append('stderr', `${error && error.message ? error.message : error}\n`)
    }
  } else {
    runtime.run(code.value, isClang ? { standard: cStandard.value } : {})
  }
}

function stop() {
  if (isJava) {
    statusText.value = '正在停止，当前准备步骤完成后将取消运行'
    showProgress.value = false
  }
  runtime?.stop()
}

// ------------------------------------------------------------- interaction

function submitInput(line) {
  if (!inputPromptVisible.value) return
  if (!isJava && new TextEncoder().encode(line).length > 8192) {
    snackbarText.value = '单次输入最多 8192 字节，请缩短后重试'
    return
  }
  inputPromptVisible.value = false
  append('stdin', line + '\n')
  runtime.submitInput(line)
}

function endInput() {
  inputPromptVisible.value = false
  runtime.endInput()
}

function replaceProject(text, extraFiles = []) {
  const files = project.value.files
  if ((files.length > 1 || files[0].text !== DEFAULT_CODE.java) &&
      !window.confirm('这会替换当前全部 Java 文件。确定继续吗？')) return false
  const next = newProject(text)
  if (extraFiles.length) {
    next.files.push(...extraFiles.map(file => ({ ...file })))
    next.autoName = false
  }
  project.value = next
  return true
}

function loadExample(example) {
  if (isJava && !replaceProject(example.code, example.files)) return
  importedName.value = null
  if (isClang) cStandard.value = example.standard || 'c++17'
  if (!isJava) code.value = example.code
  statusText.value = `已加载示例：${example.title}`
  statusKind.value = 'idle'
}

function resetCode() {
  if (isJava && !replaceProject(DEFAULT_CODE.java)) return
  importedName.value = null
  localStorage.removeItem(`ide.code.${language.id}`)
  if (isClang) cStandard.value = 'c++17'
  if (!isJava) code.value = DEFAULT_CODE[language.id]
  statusText.value = '已重置为默认代码'
  statusKind.value = 'idle'
}

function openSource({ name, text, files, archive }) {
  if (archive) project.value = archive
  else if (isJava) importJava(project.value, files)
  else {
    code.value = text
    importedName.value = name
  }
  if (isClang) cStandard.value = initialStandard(name)
  clearOutput()
  statusText.value = archive ? `已载入 ${archive.files.length} 个 Java 文件` : '文件已打开'
  statusKind.value = 'idle'
  saveDraft()
}

const downloadZip = computed(() => isJava && project.value.files.length > 1)

function downloadFile() {
  let name = fileName.value
  let blob
  if (downloadZip.value) {
    const main = javaName(effectiveMainClass.value.split('.').pop())
    name = main ? main.replace(/\.java$/, '.zip') : 'Java.zip'
    try {
      const sources = Object.fromEntries(project.value.files.map(file => [file.name, strToU8(file.text)]))
      blob = new Blob([zipSync(sources)], { type: 'application/zip' })
    } catch {
      snackbarText.value = '生成 ZIP 失败，请检查文件大小后重试'
      return
    }
  } else {
    blob = new Blob([code.value], { type: 'text/plain;charset=utf-8' })
  }
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function copyOutput() {
  const text = outputLines.value.map((line) => line.text).join('')
  if (!text) {
    snackbarText.value = '终端没有可复制的内容'
    return
  }
  try {
    await navigator.clipboard.writeText(text)
    snackbarText.value = '已复制终端内容'
  } catch {
    snackbarText.value = '复制失败（浏览器未授权剪贴板）'
  }
}

function switchLanguage() {
  router.push({ name: 'select' })
}

// -------------------------------------------------------------- lifecycle

onMounted(() => {
  window.addEventListener('pagehide', flushDraft)
  if (!isJava) code.value = localStorage.getItem(`ide.code.${language.id}`) ?? DEFAULT_CODE[language.id]

  if (isClang) {
    const saved = localStorage.getItem('ide.clang.standard')
    cStandard.value = standards.includes(saved) ? saved : initialStandard(importedName.value)
  }

  const handlers = {
    onOutput: append,
    onStatus: handleStatus,
    onProgress: (percent) => {
      statusText.value = percent < 100 ? '正在加载 Clang' : '正在编译代码'
      progress.value = percent < 100 ? percent : 0
    },
    onDone: handleDone,
    onEvent: handleEvent,
    onInputRequest: () => {
      inputPromptVisible.value = true
    },
  }

  if (isJava) {
    runtime = createJavaRuntime(handlers)
  } else {
    runtime = createWorkerRuntime(
      isPython ? runtimes.python + '/pyodide/worker.js' : runtimes.clang + '/clang-worker.js',
      handlers,
      isPython ? 30000 : 10000,
    )
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('pagehide', flushDraft)
  flushDraft()
  runtime?.destroy?.()
  if (isJava) runtime?.stop()
})

function flushDraft() {
  if (saveTimer !== null) saveDraft()
}

function saveDraft() {
  clearTimeout(saveTimer)
  saveTimer = null
  try {
    if (isJava) {
      localStorage.setItem(projectKey, JSON.stringify(project.value))
      return
    }
    localStorage.setItem(`ide.code.${language.id}`, code.value)
    if (isClang) localStorage.setItem('ide.clang.standard', cStandard.value)
    const key = `ide.filename.${language.id}`
    if (importedName.value) localStorage.setItem(key, importedName.value)
    else localStorage.removeItem(key)
  } catch {
    snackbarText.value = '草稿保存失败，请用 Ctrl+S 下载代码'
  }
}

watch(isJava ? project : [code, importedName, cStandard], () => {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(saveDraft, 400)
}, { deep: isJava })
</script>

<template>
  <div class="ide-page">
    <v-toolbar color="surface" class="app-toolbar px-2" height="68">
      <IdeBrand class="ml-sm-3 ml-1" />
      <v-spacer />
      <v-btn :icon="dark ? mdiWeatherSunny : mdiWeatherNight" size="small" title="切换主题" @click="props.toggleTheme?.()" />
      <v-btn
        :prepend-icon="mdiSwapHorizontal"
        variant="text"
        class="mx-2"
        color="secondary"
        @click="switchLanguage"
      >
        切换语言
      </v-btn>
      <v-btn
        :prepend-icon="mdiPlay" variant="flat" min-width="96"
        color="primary"
        class="mr-2"
        v-if="!busy"
        @click="run"
      >
        运行
      </v-btn>
      <v-btn
        :prepend-icon="mdiStop" min-width="96"
        color="error"
        variant="tonal"
        class="mr-2"
        v-else
        @click="stop"
      >
        停止
      </v-btn>
    </v-toolbar>

    <div class="ide-body d-flex" :style="{ '--editor-ratio': editorRatio }">
      <v-card class="editor-pane d-flex flex-column" variant="flat"
        :style="{ '--code-size': fontSize + 'px' }" @keydown.capture="zoomShortcut">
        <v-toolbar height="60" color="surface" class="pane-toolbar px-2">
          <v-icon :icon="currentLanguage.icon" :color="language.color" class="file-icon mx-2" />
          <span v-if="!isJava" class="filename text-truncate mr-2" :title="fileName">{{ fileName }}</span>

          <v-text-field
            v-if="isJava"
            v-model="project.main"
            density="compact"
            variant="outlined"
            hide-details
            label="主类" persistent-placeholder
            :placeholder="derivedMainClass"
            class="main-class-field mx-1"
          />

          <v-menu v-if="isClang" location="bottom start" :offset="6">
            <template #activator="{ props: menuProps }">
              <v-btn v-bind="menuProps" class="standard-button" variant="tonal" color="secondary"
                :disabled="busy" title="选择编译标准" :append-icon="mdiChevronDown">
                {{ cStandard.toUpperCase() }}
              </v-btn>
            </template>
            <v-list density="compact" rounded="lg" min-width="170" aria-label="编译标准">
              <template v-for="standard in standards" :key="standard">
                <v-divider v-if="standard === 'c89'" class="my-1" />
                <v-list-item :active="standard === cStandard" color="secondary"
                  :title="standard.toUpperCase()" @click="cStandard = standard">
                  <template v-if="standard === cStandard" #append>
                    <v-icon :icon="mdiCheck" size="18" />
                  </template>
                </v-list-item>
              </template>
            </v-list>
          </v-menu>

          <div class="font-controls" role="group" aria-label="代码字号">
            <button title="缩小代码字号 (Ctrl/⌘ −)" :disabled="fontSize <= 10" @click="resizeCode(-2)">A−</button>
            <button class="font-value" title="恢复默认字号 (Ctrl/⌘ 0)" @click="resizeCode(0)">{{ fontSize }}px</button>
            <button title="放大代码字号 (Ctrl/⌘ +)" :disabled="fontSize >= 40" @click="resizeCode(2)">A+</button>
          </div>
          <v-spacer />

          <OpenFile :project="project" :language="language" :code="code" :busy="busy"
            @opened="openSource" @before-switch="saveDraft" @download="downloadFile" />
          <v-menu>
            <template #activator="{ props: menuProps }">
              <v-btn v-bind="menuProps" :disabled="busy" size="small" :prepend-icon="mdiLightbulbOnOutline" variant="text">
                示例
              </v-btn>
            </template>
            <v-list density="compact" rounded="lg">
              <v-list-item
                v-for="example in examples"
                :key="example.title"
                :title="example.title"
                @click="loadExample(example)"
              />
            </v-list>
          </v-menu>

          <v-btn size="small" :disabled="busy" :prepend-icon="mdiRestore" variant="text" @click="resetCode">重置</v-btn>
          <v-btn size="small" :prepend-icon="mdiDownload" variant="text" @click="downloadFile"
            :title="downloadZip ? '下载全部 Java 文件为 ZIP (Ctrl+S / ⌘S)' : '下载当前源文件 (Ctrl+S / ⌘S)'">
            {{ downloadZip ? '下载 ZIP' : '下载' }}
          </v-btn>
        </v-toolbar>
        <v-divider />
        <JavaTabs v-if="isJava" v-model="project" :busy="busy" />
        <CodeEditor v-for="(file, i) in project?.files" :key="project.autoName ? 0 : file.name" v-show="project.active === i"
          v-model="file.text" :files="project.files" :language="language.id" :dark="dark" @run="run" />
        <CodeEditor v-if="!isJava" v-model="code" :is-c="isC" :language="language.id" :dark="dark" @run="run" />
      </v-card>
      <PaneDivider v-model="editorRatio" />
      <v-card class="side-pane d-flex flex-column" variant="flat">
        <v-toolbar height="60" color="surface" class="pane-toolbar px-2">
          <v-icon :icon="mdiConsole" color="secondary" class="mx-2" />
          <span class="text-subtitle-2">终端</span>
          <v-spacer />
          <v-btn size="small" :prepend-icon="mdiContentCopy" @click="copyOutput">复制输出</v-btn>
          <v-btn size="small" :prepend-icon="mdiEraser" @click="clearOutput">清空</v-btn>
        </v-toolbar>
        <OutputConsole
          :lines="outputLines"
          :busy="busy"
          :status-text="statusText"
          :status-kind="statusKind"
          :show-input="inputPromptVisible"
          :progress="progress"
          :show-progress="showProgress"
          class="console-box"
          @submit-input="submitInput"
          @end-input="endInput"
          @stop="stop"
        />

      </v-card>
    </div>

    <RuntimePreparation v-if="busy && showProgress && !inputPromptVisible"
      :language="currentLanguage" :stage="statusText" :progress="progress" @stop="stop" />

    <v-snackbar :model-value="!!snackbarText" @update:model-value="snackbarText = ''" :timeout="2000" location="bottom" multi-line>
      {{ snackbarText }}
    </v-snackbar>
  </div>
</template>

<style scoped>
.ide-page { height: 100dvh; display: flex; flex-direction: column; }
.ide-page :deep(.v-toolbar) { flex: none; }
.font-controls { display: flex; align-items: center; flex: none; margin-inline: 12px; border: 1px solid rgba(var(--v-border-color), .16); border-radius: 10px; color: rgb(var(--v-theme-secondary)); }
.font-controls button { height: 34px; width: 38px; font-size: 14px; font-weight: 600; border-radius: 9px; }
.font-controls .font-value { width: 44px; font-size: 13px; font-weight: 500; font-variant-numeric: tabular-nums; }
.font-controls button:hover { background: rgba(var(--v-theme-secondary), .09); }
.font-controls button:disabled { opacity: .4; }
@container (max-width: 700px) {
  .font-controls { margin-inline: 6px; }
  .font-controls button { width: 30px; }
  .font-controls .font-value { width: 36px; }
}
@container (max-width: 535px) {
  .file-icon { display: none; }
  .editor-pane .filename { min-width: 0; }
  .editor-pane .main-class-field { max-width: 105px; }
  .editor-pane .standard-button { padding-inline: 7px; }
}
@container (max-width: 455px) {
  .editor-pane .pane-toolbar :deep(.v-btn--size-small) { padding-inline: 4px; }
}
@container (max-width: 419px) {
  .editor-pane .pane-toolbar :deep(.v-toolbar__content) {
    height: auto !important;
    flex-wrap: wrap;
    justify-content: space-between;
    padding-block: 6px 2px;
  }
  .editor-pane .pane-toolbar :deep(.v-spacer) { flex-basis: 100%; }
  .editor-pane .filename { max-width: calc(100% - 215px); }
}
@container (max-width: 325px) {
  .side-pane :deep(.v-btn__prepend) { display: none; }
}
.app-toolbar { box-shadow: 0 1px 3px rgba(30, 45, 65, .09); }
.ide-body { flex: 1; min-height: 0; padding: 20px; }
.editor-pane, .side-pane, .console-box { min-width: 0; min-height: 0; flex: 1; }
.editor-pane, .side-pane {
  box-shadow: 0 1px 3px rgba(24, 39, 57, .10), 0 3px 10px rgba(24, 39, 57, .04);
}
.editor-pane, .side-pane { container-type: inline-size; }
.editor-pane { flex-grow: var(--editor-ratio); }
.side-pane { flex-grow: calc(1 - var(--editor-ratio)); }
.filename { font-size: 15px; font-weight: 500; min-width: 48px; }
.standard-button { height: 34px; font-size: 13px; padding-inline: 12px; flex-shrink: 0; }
.main-class-field { min-width: 88px; max-width: 130px; }
.pane-toolbar :deep(.v-btn) { text-transform: none; letter-spacing: 0; }
.pane-toolbar :deep(.v-btn--variant-text) { color: rgb(var(--v-theme-secondary)); }
.pane-toolbar :deep(.v-btn__prepend) { margin-inline-end: 5px; }
.pane-toolbar :deep(.v-btn--size-small) { font-size: 13px; height: 36px; padding-inline: 10px; }
@container (max-width: 700px) {
  .editor-pane :deep(.v-btn__prepend) { display: none; }
  .editor-pane :deep(.v-btn--size-small) { min-width: auto; padding-inline: 8px; }
}
@media (max-width: 960px) {
  .editor-pane { flex: 1.4; }
  .side-pane { flex: 1; }
  .ide-body { flex-direction: column; padding: 10px; gap: 10px; }
}
@media (max-width: 560px) {
  .app-toolbar :deep(.v-btn) { margin-inline: 1px !important; }
  .app-toolbar :deep(.v-btn:not(.v-btn--icon)) { min-width: 0 !important; padding-inline: 8px; }
  .ide-page :deep(.v-btn__prepend), .file-icon { display: none; }
  .main-class-field { max-width: 96px; }
  .editor-pane :deep(.v-btn--size-small) { padding-inline: 5px; min-width: 0; }
  .standard-button { padding-inline: 8px; }
  .filename { font-size: 13px; min-width: 0; }
}
@media (max-width: 359px) {
  .editor-pane :deep(.v-btn--size-small) { padding-inline: 3px; }
  .editor-pane .standard-button { padding-inline: 6px; }
  .filename { font-size: 12px; }
}
</style>
