<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'

defineProps({
  language: { type: Object, required: true },
  stage: { type: String, required: true },
  progress: Number,
})
const emit = defineEmits(['stop'])
const visible = ref(false)
const seconds = ref(0)
let delay, clock

onMounted(() => {
  // 短暂的热启动只更新终端状态，避免弹窗闪烁。
  const start = performance.now()
  delay = setTimeout(() => {
    visible.value = true
  }, 300)
  clock = setInterval(() => {
    seconds.value = Math.floor((performance.now() - start) / 1000)
  }, 1000)
})

onBeforeUnmount(() => {
  clearTimeout(delay)
  clearInterval(clock)
})
</script>

<template>
  <v-dialog v-model="visible" max-width="420" aria-labelledby="runtime-title">
    <v-card class="pa-6 preparation" rounded="xl">
      <div class="d-flex align-center ga-3">
        <v-avatar :color="language.color" size="44" variant="tonal" rounded="lg">
          <v-icon :icon="language.icon" size="30" />
        </v-avatar>
        <h2 id="runtime-title" class="text-h6 font-weight-bold">正在准备 {{ language.name }} 环境</h2>
      </div>
      <p class="text-body-2 text-medium-emphasis mt-4">
        {{ seconds < 12 ? '首次加载可能需要一点时间，准备好后会自动运行代码。' : '还在准备中。你可以先收起窗口，程序开始运行时会在终端显示结果。' }}
      </p>
      <div class="d-flex align-center mt-5 mb-2 text-body-2">
        <span role="status">{{ stage }}{{ progress > 0 ? ' · ' + progress + '%' : '' }}</span>
        <v-spacer />
        <span class="text-medium-emphasis">已等待 {{ seconds }} 秒</span>
      </div>
      <v-progress-linear color="primary" rounded height="5" :model-value="progress"
        :indeterminate="!progress" />
      <div class="d-flex justify-end ga-2 mt-6">
        <v-btn variant="text" @click="visible = false; emit('stop')">停止运行</v-btn>
        <v-btn variant="tonal" color="primary" @click="visible = false">收起</v-btn>
      </div>
    </v-card>
  </v-dialog>
</template>
