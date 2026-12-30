<script setup>
import { mdiFolderOpenOutline } from '@mdi/js'
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { importJava, javaName, projectKey, readProject } from '../javaProject'
import { decodeSource, readJavaArchive } from '../javaArchive'
import { DEFAULT_CODE, LANGUAGES, getLanguage } from '../languages'

const router = useRouter()

const props = defineProps({ language: Object, project: Object, code: String, busy: Boolean })
const emit = defineEmits(['opened', 'beforeSwitch', 'download'])
const picker = ref(null)
const pending = ref(null)
const error = ref('')
const fileTypes = LANGUAGES.flatMap(language =>
  (language.extensions || [language.fileName.slice(language.fileName.lastIndexOf('.'))])
    .map(extension => ({ extension, language })),
)

fileTypes.push({ extension: '.zip', language: getLanguage('java') })

function shortcuts(event) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.isComposing) return
  const key = event.key.toLowerCase()
  if (key !== 'o' && !(key === 's' && props.language)) return
  event.preventDefault()
  if (event.repeat) return
  if (key === 's') emit('download')
  else if (props.busy) error.value = '请先停止运行，再打开文件'
  else if (!pending.value) picker.value.click()
}

onMounted(() => window.addEventListener('keydown', shortcuts, true))
onBeforeUnmount(() => window.removeEventListener('keydown', shortcuts, true))

async function readFile(event) {
  const selected = Array.from(event.target.files)
  const file = selected[0]
  event.target.value = ''
  if (!file) return
  const target = fileTypes.find(type => file.name.toLowerCase().endsWith(type.extension))?.language
  if (selected.length > 1 && !selected.every(item => /\.java$/i.test(item.name))) {
    error.value = '多选时请只选择 Java 文件'
    return
  }
  if (!target) {
    error.value = '请选择源文件或 Java 项目 ZIP'
    return
  }
  if (/\.zip$/i.test(file.name)) {
    try {
      const archive = await readJavaArchive(file)
      if (props.busy || !picker.value) return
      const current = props.project || readProject()
      pending.value = { target, name: file.name, archive }
      if (current.autoName && current.files[0].text === DEFAULT_CODE.java && !current.main) openFile()
    } catch (reason) {
      error.value = reason.message
    }
    return
  }
  try {
    const files = await Promise.all(selected.map(async item => {
      const text = decodeSource(await item.arrayBuffer())
      return { name: target.id === 'java' ? javaName(item.name) : item.name, text }
    }))
    const text = files[0].text
    if (props.busy || !picker.value) return
    if (target.id === 'java') {
      if (files.some(item => !item.name) || new Set(files.map(item => item.name)).size !== files.length) {
        error.value = '请检查 Java 文件名是否为有效类名且没有重复'
        return
      }
      const project = props.project || readProject()
      const conflicts = files.filter(item => project.files.some(old =>
        old.name === item.name && old.text && old.text !== DEFAULT_CODE.java && old.text !== item.text))
      pending.value = { target, files, name: conflicts.map(item => item.name).join('、') }
      if (!conflicts.length) openFile()
      return
    }
    const previous = target.id === props.language?.id ? props.code : localStorage.getItem(`ide.code.${target.id}`)
    pending.value = { target, name: file.name, text }
    if (!previous || previous === DEFAULT_CODE[target.id] || previous === text) openFile()
  } catch {
    error.value = '读取失败，请检查文件是否为 UTF-8 文本'
  }
}

function openFile() {
  const { target, name, text, files, archive } = pending.value
  pending.value = null
  try {
    if (archive) localStorage.setItem(projectKey, JSON.stringify(archive))
    if (target.id === props.language?.id) {
      emit('opened', { name, text, files, archive })
      return
    }
    emit('beforeSwitch')
    if (files) {
      const project = readProject()
      importJava(project, files)
      localStorage.setItem(projectKey, JSON.stringify(project))
    } else if (!archive) {
      localStorage.setItem(`ide.code.${target.id}`, text)
      localStorage.setItem(`ide.filename.${target.id}`, name)
    }
    if (target.id === 'c') localStorage.removeItem('ide.clang.standard')
    router.push({ name: 'ide', params: { lang: target.id } })
  } catch {
    error.value = '浏览器存储空间不足，无法打开文件'
  }
}
</script>

<template>
  <input ref="picker" type="file" multiple hidden :accept="fileTypes.map(type => type.extension).join(',')" @change="readFile" />
  <v-btn :class="{ 'mt-4': !language }" :block="!language" :disabled="busy" :size="language ? 'small' : 'default'" :prepend-icon="mdiFolderOpenOutline"
    :variant="language ? 'text' : 'tonal'" :color="language ? undefined : 'secondary'"
    title="打开源文件或 Java 项目 ZIP (Ctrl+O / ⌘O)" @click="picker.click()">{{ language ? '打开' : '打开本地文件' }}</v-btn>
  <v-dialog :model-value="!!pending" max-width="400" @update:model-value="pending = null">
    <v-card v-if="pending" class="pa-6" rounded="xl">
      <h2 class="text-h6">替换 {{ pending.target.name }} 草稿？</h2>
      <p v-if="pending.archive" class="my-4 text-body-2" style="overflow-wrap:anywhere">
        「{{ pending.name }}」中的 {{ pending.archive.files.length }} 个 Java 文件将替换当前全部 Java 草稿。磁盘上的文件不会被修改。
      </p>
      <p v-else-if="pending.files" class="my-4 text-body-2">将替换同名文件「{{ pending.name }}」，其他文件会保留。</p>
      <p v-else class="my-4 text-body-2"  style="overflow-wrap:anywhere">打开「{{ pending.name }}」会替换浏览器中已有的 {{ pending.target.name }} 代码。磁盘上的文件不会被修改。</p>
      <div class="d-flex justify-end ga-2">
        <v-btn variant="text" @click="pending = null">取消</v-btn>
        <v-btn variant="flat" color="primary" @click="openFile">替换草稿</v-btn>
      </div>
    </v-card>
  </v-dialog>
  <v-snackbar :model-value="!!error" @update:model-value="error = ''">{{ error }}</v-snackbar>
</template>
