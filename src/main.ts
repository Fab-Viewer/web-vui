import '@/assets/main.css'

import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import router from './app/router'
import vuetify from './shared/plugins/vuetify'
import { i18n } from './app/i18n'
import { loadRuntimeConfig, setAuthTokenGetter, setUnauthorizedHandler } from '@/shared/api/http'
import { installGlobalErrorGuard } from '@/shared/utils/globalError'
import { useAuthStore } from '@/app/stores/auth'
import { setUiVersion } from '@/shared/utils/tx'
import APP_VERSION from 'virtual:app-version'

// 版本指纹（2026-12-28 用户定稿）：启动即定版+打印——头像悬停提示同源；交易头 txId 末段
// 全局用同一指纹（v{三级版本}-{git sha}），后端据此识别是哪个构建发的请求
setUiVersion(APP_VERSION)
console.info(`[vui] ${APP_VERSION}`)

// 部署期运行时配置（public/app-config.json）先于挂载加载：首请求前 Host 优先级已就位
await loadRuntimeConfig()

const app = createApp(App)

// 全局错误守卫：Vue 渲染错误 / window error / 未处理 Promise 拒绝 → console 留痕 + 节流 Toast
installGlobalErrorGuard(app)

app.use(createPinia())

// 会话到期主动登出（2026-12-28 用户报告「超时后停留在页面仍可查询，切菜单才提示」）：
// auth store 的到期定时器到点清会话并触发本回调 → 非公共路由回登录页带 reason=expired
useAuthStore().setExpiredRedirect(() => {
  if (!router.currentRoute.value.meta.public) router.replace({ path: '/login', query: { reason: 'expired' } })
})

// Authorization: Bearer 令牌供给（2026-10-29）：shared/http 全服务统一注入；登出/未登录返回空即不挂。
// 逐请求过期兜底（2026-12-28）：后台标签页计时器被节流时，过期转折点的首个请求就地触发回登录页
setAuthTokenGetter(() => {
  const authStore = useAuthStore()
  if (authStore.expireIfNeeded()) authStore.fireExpiredRedirect()
  return authStore.token
})

// 401 未授权全局处理（2026-11-04，用户反馈「失败后 localStorage 残留」）：有会话 = token 已死，
// 就地清会话（vui.auth/vui.permissions/弹窗收拢），非公共路由再回登录页带 reason=expired；
// 匿名场景（登录页/改密卡）无会话可清，no-op——401 文案由 shared/http 专属呈现
setUnauthorizedHandler(() => {
  const auth = useAuthStore()
  if (!auth.isLoggedIn) return
  auth.clearSession()
  if (!router.currentRoute.value.meta.public) void router.replace({ path: '/login', query: { reason: 'expired' } })
})
app.use(router)
app.use(vuetify)
app.use(i18n)

app.mount('#app')
