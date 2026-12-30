<script setup>
import { mdiArrowRight, mdiLaptop, mdiWeatherNight, mdiWeatherSunny } from '@mdi/js'
import { useRouter } from 'vue-router'
import { useTheme } from 'vuetify'
import OpenFile from '../components/OpenFile.vue'
import IdeBrand from '../components/IdeBrand.vue'
import { LANGUAGES } from '../languages'

defineProps({ toggleTheme: Function })
const theme = useTheme()
const router = useRouter()

function choose(language) {
  router.push({ name: 'ide', params: { lang: language.id } })
}
</script>

<template>
  <main class="select-page">
    <v-card tag="section" class="workspace" variant="flat">
      <header class="d-flex align-center justify-space-between">
        <IdeBrand />
        <v-btn :icon="theme.global.current.value.dark ? mdiWeatherSunny : mdiWeatherNight"
          variant="text" size="small" title="切换主题" @click="toggleTheme()" />
      </header>
      <h1>选择编程语言</h1>
      <div class="languages">
        <v-card v-for="language in LANGUAGES" :key="language.id" tag="button"
          :data-language="language.id" class="language" variant="flat"
          @click="choose(language)">
          <v-avatar :color="language.color" variant="tonal" rounded="lg" size="48">
            <v-icon :icon="language.icon" size="32" />
          </v-avatar>
          <div class="details">
            <strong>{{ language.name }}</strong>
            <div class="text-medium-emphasis">{{ language.summary }}</div>
          </div>
          <v-icon :icon="mdiArrowRight" color="primary" size="21" />
        </v-card>
      </div>
      <OpenFile />
      <p class="text-medium-emphasis">
        <v-icon :icon="mdiLaptop" size="18" />
        代码在本机运行，首次运行时加载对应环境
      </p>
    </v-card>
  </main>
</template>

<style scoped>
.select-page {
  flex: 1;
  display: grid;
  place-items: center;
  padding: 24px 16px;
}
.workspace {
  width: min(100%, 500px);
  padding: clamp(22px, 5vw, 36px);

  border-radius: 24px;
  box-shadow: 0 2px 5px rgba(29, 39, 54, .08), 0 6px 28px rgba(29, 39, 54, .05);
}
.workspace .ide-brand { font-size: 24px; }
h1 { font-size: 15px; font-weight: 500; margin: 32px 0 14px; }
.languages { display: grid; gap: 12px; }
.language {
  display: flex;
  text-align: left;
  align-items: center;
  padding: 16px;
  gap: 16px;
  border-radius: 14px;
  background: rgba(var(--v-theme-secondary), .065);
  transition: background .18s;
}
.language:hover, .language:focus-visible {
  background: rgba(var(--v-theme-secondary), .13);
}
.details { flex: 1; font-size: 13px; }
.details strong { font-size: 18px; font-weight: 600; }
p { display: flex; align-items: center; gap: 8px; font-size: 13px; margin-top: 24px; }
@media (max-width: 400px) {
  .language { padding: 12px; gap: 12px; }
  p { font-size: 12px; }
}
</style>
