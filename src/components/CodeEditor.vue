<script setup>
import { computed, shallowRef, watch } from 'vue'
import { editorCompletions } from '../completions'
import { Codemirror } from 'vue-codemirror'
import { oneDark } from '@codemirror/theme-one-dark'
import { EditorView, keymap } from '@codemirror/view'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags } from '@lezer/highlight'

const lightSyntax = syntaxHighlighting(HighlightStyle.define([
  { tag: tags.keyword, color: '#7044a0' },
  { tag: [tags.typeName, tags.className, tags.bool], color: '#116c75' },
  { tag: [tags.string, tags.character, tags.special(tags.string)], color: '#21704f' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.macroName], color: '#2359a7' },
  { tag: [tags.number, tags.constant(tags.name)], color: '#a24c16' },
  { tag: [tags.comment, tags.meta], color: '#63738a' },
  { tag: tags.invalid, color: '#ba3340' },
]))

const props = defineProps({
  modelValue: { type: String, default: '' },
  language: { type: String, default: 'python' },
  files: { type: Array, default: () => [] },
  isC: Boolean,
  dark: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue', 'run'])

const languageExtension = shallowRef([])
const loadLanguage = {
  python: () => import('@codemirror/lang-python').then(m => m.python()),
  java: () => import('@codemirror/lang-java').then(m => m.java()),
  c: () => import('@codemirror/lang-cpp').then(m => m.cpp()),
}

watch(() => props.language, async (id) => {
  const extension = await loadLanguage[id]()
  if (id === props.language) languageExtension.value = extension
}, { immediate: true })

const completions = editorCompletions(props)
const extensions = computed(() => [
  languageExtension.value,
  EditorView.lineWrapping,
  completions,
  keymap.of([
    {
      key: 'Mod-Enter',
      run: () => {
        emit('run')
        return true
      },
    },
  ]),
  props.dark ? oneDark : lightSyntax,
])

function onChange(value) {
  emit('update:modelValue', value)
}
</script>

<template>
  <div class="editor-wrap">
    <Codemirror
      :model-value="modelValue"
      :extensions="extensions"
      :indent-with-tab="true"
      :tab-size="4"
      placeholder="在这里编写代码，按 Ctrl+Enter（macOS 为 Cmd+Enter）运行"
      @update:model-value="onChange"
    />
  </div>
</template>

<style scoped>
.editor-wrap {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
</style>
