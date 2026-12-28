<script setup lang="ts">
import { useRouter } from 'vue-router'

import FvShell from './FvShell.vue'

/* KeepAlive 缓存白名单（2026-12-28）：meta.keepAlive 路由的**路由名**清单——对应视图组件须以
   defineOptions({ name }) 声明同名（include 按组件名匹配；路由名派生口径见 registry collectRoutes，
   改功能 URL 时两处同步）。include 必备：非白名单页（首页/安全/登录策略等）须走「进出即重建」的
   「进来重置」约定（2026-12-28 用户定稿） */
const router = useRouter()
const keepAliveViews = router.getRoutes().filter((r) => r.meta.keepAlive).map((r) => String(r.name))
</script>

<!-- 主界面布局：应用壳（侧栏 + 顶栏）包裹路由视图；登录页不经过此布局。
     KeepAlive（2026-12-28）：include 白名单缓存——白名单页切出整页保留（查询条件/结果/滚动位置，
     setup 仅首进执行=「进来重置」约定对这些页天然豁免）、切回零重查询零重渲染；非白名单页不缓存
     （vnode 不带 keep-alive 标记，卸载走普通路径），约定不变。缓存随布局整体卸载销毁——登出/401
     跳登录页即全量清空，无跨会话串号。:max=6 LRU 兜内存（大表页的 DOM 是大头，超限淘汰最久未访问页）。
     槽内不得再套 v-if/分支：模板编译会给分支 vnode 加 key（v-if=0/else=1），KeepAlive 缓存键取
     vnode.key ?? vnode.type——key 恒 0 会让全部页面共用一个缓存槽、跨页实例互串（2026-12-28 实证崩源：
     parentComponent.ctx.deactivate is not a function 连环渲染错） -->
<template>
  <FvShell>
    <router-view v-slot="{ Component }">
      <KeepAlive :include="keepAliveViews" :max="6">
        <component :is="Component" />
      </KeepAlive>
    </router-view>
  </FvShell>
</template>
