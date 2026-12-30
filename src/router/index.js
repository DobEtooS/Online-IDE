import { createRouter, createWebHashHistory } from 'vue-router'
import { getLanguage } from '../languages'
import LanguageSelectView from '../views/LanguageSelectView.vue'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'select', component: LanguageSelectView },
    { path: '/ide/:lang', name: 'ide', component: () => import('../views/IdeView.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

// Hash 可直接打开，也可通过前进、后退改变语言。
router.beforeEach(to => {
  if (to.name === 'ide' && !getLanguage(to.params.lang)) return { name: 'select' }
})

router.afterEach((to, from, failure) => {
  // CheerpJ 绑定到当前窗口。离开已启动的 Java 环境时释放它，避免重复初始化。
  if (!failure && from.params.lang === 'java' && to.path !== from.path && window.cheerpjInit) {
    window.location.reload()
  }
})

export default router
