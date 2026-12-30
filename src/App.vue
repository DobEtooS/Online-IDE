<script setup>
import { onMounted } from 'vue'
import { useTheme } from 'vuetify'

const theme = useTheme()

onMounted(() => {
  const saved = localStorage.getItem('ide-theme')
  if (saved === 'dark' || saved === 'light') {
    theme.global.name.value = saved
  }
})

function toggleTheme() {
  const next = theme.global.current.value.dark ? 'light' : 'dark'
  theme.global.name.value = next
  localStorage.setItem('ide-theme', next)
}
</script>

<template>
  <v-app>
    <router-view v-slot="{ Component }">
      <component :is="Component" :key="$route.path" :toggle-theme="toggleTheme" />
    </router-view>
  </v-app>
</template>
