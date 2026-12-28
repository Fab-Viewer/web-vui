/// <reference types="vite/client" />

/** 构建期版本指纹（vite.config.ts appVersionPlugin 虚拟模块，2026-12-28）：`v{三级版本}-{git sha}`
 *  单字符串——头像悬停提示、main.ts 启动 console、交易头 txId 末段（setUiVersion）共用 */
declare module 'virtual:app-version' {
  const APP_VERSION: string
  export default APP_VERSION
}
