import { fileURLToPath, URL } from 'node:url'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'
import vuetify from 'vite-plugin-vuetify'

// 构建期版本指纹（2026-12-28 用户定稿）：`v{三级版本}-{git 短 sha}`——版本号取 package.json
// （人工按 semver 三级 bump）、sha 取当前提交。经虚拟模块 virtual:app-version 注入一个字符串：
// 头像悬停提示 / main.ts 启动 console / 交易头 txId 末段（setUiVersion）三处同源共用；部署侧
// 站点根 VERSION 文件（deploy.sh 生成）同 sha 可对照。dev server 启动时同样注入（sha=HEAD）。
// 不用 define：rolldown-vite（vite 8）dev 转换不落 define 替换（实测 /src 模块保持原标识符）
const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf-8')) as { version: string }

function gitShortSha(): string {
  try {
    return execSync('git rev-parse --short HEAD').toString().trim()
  } catch {
    return 'unknown'
  }
}

/** 版本指纹虚拟模块：import APP_VERSION from 'virtual:app-version'（默认导出即指纹串） */
function appVersionPlugin(): Plugin {
  const label = `v${pkg.version}-${gitShortSha()}`
  return {
    name: 'vui-app-version',
    resolveId(id) {
      return id === 'virtual:app-version' ? '\0virtual:app-version' : null
    },
    load(id) {
      return id === '\0virtual:app-version' ? `export default ${JSON.stringify(label)}` : null
    },
  }
}

// https://vite.dev/config/
export default defineConfig(() => {
  return {
    plugins: [appVersionPlugin(), vue(), vueDevTools(), vuetify({ autoImport: true })],
    // FV_ 前缀 env 暴露给 import.meta.env（全局后端 Host FV_APP_HOST，2026-10-16）
    envPrefix: ['VITE_', 'FV_'],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    // 2026-10-16：请求直连绝对 Host（env FV_APP_HOST + 服务 service 前缀），不走 dev proxy
    server: {},
  }
})
