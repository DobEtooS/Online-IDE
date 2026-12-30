<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'

const ratio = defineModel({ required: true })
const defaultRatio = 1.4 / 2.4
const storageKey = 'ide.editor.split'
const divider = ref(null)
const width = ref(1000)
const dragging = ref(false)
const min = computed(() => Math.max(.2, 420 / width.value))
const max = computed(() => Math.min(.85, 1 - 265 / width.value))
let preferred = Number(localStorage.getItem(storageKey)) || defaultRatio
let startX, startRatio

function resize(value) {
  if (width.value >= 685) ratio.value = Math.max(min.value, Math.min(max.value, value))
}

async function save() {
  await nextTick()
  preferred = ratio.value
  try {
    localStorage.setItem(storageKey, String(preferred))
  } catch {
    // Storage may be unavailable in private browsing.
  }
}

function start(event) {
  if (event.button !== 0 || dragging.value) return
  divider.value.setPointerCapture(event.pointerId)
  startX = event.clientX
  startRatio = ratio.value
  dragging.value = true
}

function move(event) {
  if (dragging.value && divider.value.hasPointerCapture(event.pointerId)) {
    resize(startRatio + (event.clientX - startX) / width.value)
  }
}

function finish() {
  dragging.value = false
  save()
}

function adjust(value) {
  resize(value)
  save()
}

const observer = new ResizeObserver(([entry]) => {
  if (!divider.value?.offsetWidth) return
  width.value = entry.contentRect.width - divider.value.offsetWidth
  resize(preferred)
})
onMounted(() => observer.observe(divider.value.parentElement))
onBeforeUnmount(() => observer.disconnect())
</script>

<template>
  <div ref="divider" class="divider" :class="{ dragging }" tabindex="0"
    role="separator" aria-orientation="vertical" aria-label="编辑器宽度"
    :aria-valuenow="Math.round(ratio * 100)" :aria-valuemin="Math.round(min * 100)" :aria-valuemax="Math.round(max * 100)"
    title="左右拖动调整宽度，双击恢复默认比例"
    @pointerdown="start" @pointermove="move" @lostpointercapture="finish"
    @dblclick="adjust(defaultRatio)" @keydown.left.prevent="adjust(ratio - .02)"
    @keydown.right.prevent="adjust(ratio + .02)" @keydown.enter.prevent="adjust(defaultRatio)" />
</template>

<style scoped>
.divider {
  flex: 0 0 18px;
  display: grid;
  place-items: center;
  cursor: col-resize;
  touch-action: none;
  user-select: none;
}
.divider::before {
  content: '';
  width: 4px;
  height: 44px;
  border-radius: 4px;
  background: rgba(var(--v-theme-secondary), .35);
  transition: background .15s, height .15s;
}
.divider:is(:hover, :focus-visible, .dragging)::before {
  background: rgb(var(--v-theme-primary));
  height: 80px;
}
@media (max-width: 960px) {
  .divider { display: none; }
}
</style>
