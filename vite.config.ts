import { fileURLToPath, URL } from 'node:url'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'
import vuetify from 'vite-plugin-vuetify'

// 构建期版本指纹（2026-12-28）：package.json 版本号 + 当前提交短 sha + 构建时刻——经虚拟模块
// virtual:app-version 注入（main.ts 启动 console + FvShell 头像悬停提示共用）；部署侧站点根
// VERSION 文件（deploy.sh 生成，同 sha 同源）可对照。dev server 启动时同样注入（sha=HEAD）。
// 不用 define：rolldown-vite（vite 8）dev 转换不落 define 替换（实测 /src 模块保持原标识符）
const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf-8')) as { version: string }

function gitShortSha(): string {
  try {
    return execSync('git rev-parse --short HEAD').toString().trim()
  } catch {
    return 'unknown'
  }
}

/** 版本指纹虚拟模块：import APP_VERSION from 'virtual:app-version' */
function appVersionPlugin(): Plugin {
  const build = { version: pkg.version, sha: gitShortSha(), builtAt: new Date().toISOString() }
  return {
    name: 'vui-app-version',
    resolveId(id) {
      return id === 'virtual:app-version' ? '\0virtual:app-version' : null
    },
    load(id) {
      return id === '\0virtual:app-version' ? `export default ${JSON.stringify(build)}` : null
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
