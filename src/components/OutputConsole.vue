<script setup>
import { mdiAlertCircle, mdiCheckCircle, mdiCircleOutline, mdiKeyboardOutline, mdiPlayCircle, mdiProgressClock } from '@mdi/js'
import { ref, watch } from 'vue'

const props = defineProps({
  lines: Array,
  busy: Boolean,
  statusText: String,
  statusKind: String,
  showInput: Boolean,
  progress: Number,
  showProgress: Boolean,
})

const emit = defineEmits(['submit-input', 'end-input', 'stop'])
const scrollEl = ref(null)
const cursor = ref(null)
const icons = {
  idle: mdiCircleOutline, loading: mdiProgressClock, running: mdiPlayCircle,
  done: mdiCheckCircle, error: mdiAlertCircle,
}

watch(() => [props.lines.length, props.showInput], () => {
  if (props.showInput) cursor.value?.focus()
  scrollEl.value.scrollTop = scrollEl.value.scrollHeight
}, { flush: 'post' })

function focusTerminal() {
  if (window.getSelection()?.isCollapsed) cursor.value?.focus()
}

function keydown(event) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.ctrlKey && event.key === 'd') {
    event.preventDefault()
    emit('end-input')
  } else if (event.ctrlKey && event.key === 'c' && window.getSelection()?.isCollapsed) {
    event.preventDefault()
    emit('stop')
  }
}

function submit(event) {
  if (event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  emit('submit-input', cursor.value.textContent)
}
</script>

<template>
  <div class="console-root d-flex flex-column">
    <div ref="scrollEl" class="console-scroll flex-grow-1 console-surface monospace"
      @click="focusTerminal" @keydown="keydown">
      <span v-for="(line, index) in lines" :key="index"
        :class="['console-line', 'console-' + line.stream]">{{ line.text }}</span><span
        v-if="showInput" ref="cursor" class="terminal-input" role="textbox"
        aria-label="终端输入" contenteditable="plaintext-only" spellcheck="false"
        autocapitalize="off" @keydown.enter="submit"
        @beforeinput="['insertParagraph', 'insertLineBreak'].includes($event.inputType) && submit($event)"
      ></span>
      <div v-if="!lines.length && !busy" class="console-empty">点击「运行」或在编辑器按 Ctrl / ⌘ + Enter</div>
    </div>

    <v-progress-linear v-if="showProgress" :model-value="progress" color="secondary"
      :indeterminate="progress === 0" height="3" />
    <div class="status-row d-flex align-center px-4" role="status">
      <v-icon :icon="showInput ? mdiKeyboardOutline : icons[statusKind]" size="16"
        :color="statusKind === 'error' ? 'error' : statusKind === 'done' ? 'success' : 'secondary'" />
      <span class="text-caption ml-2">{{ showInput ? '等待输入 · Enter 提交' : statusText }}</span>
      <v-spacer />
      <v-btn v-if="showInput" size="small" variant="text" title="Ctrl+D" @click="emit('end-input')">结束输入</v-btn>
    </div>
  </div>
</template>

<style scoped>
.console-surface {
  min-height: 0;
  padding: 16px;
  font-size: 14px;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: #1d2430;
  color: #ecf0f7;
  cursor: text;
}
.console-stderr { color: #ff9888; }
.console-system, .console-empty { color: #a9b6ca; }
.terminal-input, .console-stdin { color: #77e5d0; }
.terminal-input { outline: none; caret-color: #77e5d0; }
.terminal-input:empty::after {
  content: '';
  display: inline-block;
  width: .6em;
  height: 1.15em;
  vertical-align: text-bottom;
  border: 1px solid currentColor;
}
.terminal-input:empty:focus::after { background: currentColor; }
.status-row { min-height: 38px; }
</style>
