/// <reference types="vite/client" />

/** 构建期版本指纹（vite.config.ts appVersionPlugin 虚拟模块，2026-12-28）：版本号+git sha+
 *  构建时刻三件指纹——FvShell 头像悬停提示与 main.ts 启动 console 共用 */
declare module 'virtual:app-version' {
  const APP_VERSION: { version: string; sha: string; builtAt: string }
  export default APP_VERSION
}
