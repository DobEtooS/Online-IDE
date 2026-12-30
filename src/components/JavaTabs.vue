<script setup>
import { computed, ref, watch, nextTick } from 'vue'
import { mdiPlus, mdiPencilOutline, mdiDeleteOutline } from '@mdi/js'
import { javaName } from '../javaProject'

const project = defineModel({ required: true })
defineProps({ busy: Boolean })
const current = computed(() => project.value.files[project.value.active])
const mode = ref('')
const input = ref('')
const strip = ref(null)
const error = computed(() => {
  const name = javaName(input.value)
  if (!name) return '请输入类名，例如 Animal 或 Animal.java'
  if (project.value.files.some(file => file.name === name && !(mode.value === 'rename' && file === current.value))) return '该文件已存在'
  return ''
})

function show(action) {
  input.value = action === 'rename' ? current.value.name.slice(0, -5) : ''
  mode.value = action
}

function apply() {
  const p = project.value
  const name = javaName(input.value)
  if (mode.value === 'delete') {
    if (p.files.length === 1) return
    p.files.splice(p.active, 1)
    p.active = Math.min(p.active, p.files.length - 1)
  } else if (error.value) return
  else if (mode.value === 'rename') current.value.name = name
  else {
    p.files.push({ name, text: `public class ${name.slice(0, -5)} {\n    \n}\n` })
    p.active = p.files.length - 1
  }
  p.autoName = false
  mode.value = ''
}

watch(() => current.value.name, async () => {
  await nextTick()
  strip.value?.querySelector('.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}, { immediate: true })
</script>

<template>
  <div class="java-tabs d-flex align-center">
    <div ref="strip" class="files d-flex">
      <button v-for="(file, i) in project.files" :key="file.name" type="button"
        :class="{ selected: project.active === i }" :aria-pressed="project.active === i"
        @click="project.active = i" @dblclick="!busy && show('rename')">{{ file.name }}</button>
    </div>
    <v-btn variant="text" size="x-small" :icon="mdiPlus" title="新建 Java 文件" :disabled="busy" @click="show('new')" />
    <v-btn variant="text" size="x-small" :icon="mdiPencilOutline" title="重命名文件" :disabled="busy" @click="show('rename')" />
    <v-btn variant="text" size="x-small" :icon="mdiDeleteOutline" title="删除文件" :disabled="busy || project.files.length === 1" @click="show('delete')" />
  </div>
  <v-dialog :model-value="!!mode" max-width="400" @update:model-value="mode = ''">
    <v-card v-if="mode" class="pa-6" rounded="xl">
      <form @submit.prevent="apply">
        <h2 class="text-h6 mb-4">{{ mode === 'delete' ? '删除文件' : mode === 'new' ? '新建 Java 文件' : '重命名文件' }}</h2>
        <p v-if="mode === 'delete'" class="mb-4">确定删除「{{ current.name }}」？此操作无法撤销。</p>
        <v-text-field v-else v-model="input" autofocus label="文件名" placeholder="Animal.java" variant="outlined"
          :error-messages="input ? error : ''" :hint="mode === 'rename' ? '请同步修改代码中的类名和引用' : '自动补全 .java 后缀'" persistent-hint />
        <div class="d-flex justify-end ga-2 mt-3">
          <v-btn variant="text" @click="mode = ''">取消</v-btn>
          <v-btn type="submit" :color="mode === 'delete' ? 'error' : 'primary'" :disabled="mode !== 'delete' && !!error">
            {{ mode === 'delete' ? '删除' : mode === 'new' ? '新建' : '保存' }}
          </v-btn>
        </div>
      </form>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.java-tabs { flex: none; padding-right: 6px; border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity)); }
.files { overflow-x: auto; scrollbar-width: thin; }
.files button { padding: 9px 15px; font-size: 13px; white-space: nowrap; border-bottom: 2px solid transparent; }
.files button:hover { background: rgba(var(--v-theme-on-surface), .05); }
.files .selected { color: rgb(var(--v-theme-primary)); background: rgba(var(--v-theme-primary), .08); border-color: currentColor; font-weight: 600; }
</style>
