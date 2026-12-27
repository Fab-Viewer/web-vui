<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { EChartsCoreOption } from 'echarts/core'

import FvCard from '@/shared/components/FvCard.vue'
import FvIconButton from '@/shared/components/FvIconButton.vue'
import DashboardChartPanel from './DashboardChartPanel.vue'
import type { EChartsInstance } from '../utils/echarts'
import { createLoadingChart, type LoadingChartController, type LoadingSeries, type TimeWindow } from './useLoadingChart'

/**
 * 监控 Dashboard · B 区「FAB / LIST Loading」（模块2 · 07 §三，2026-12-24）：
 * 每个服务类别一张卡片（FAB / LIST），卡内**按环境分图**（一个环境一张折线图，标题「环境名 + 服务类名 +
 * Server Loading」），每个 Host IP 一条折线；横轴恒 30 分钟窗口。
 * 数据 / 轮询 / 增量合并 / 关注环境过滤归父组件 MonitorDashboard；本组件只负责把 `groups` 画出来：
 * 每图一个 useLoadingChart 控制器（序列与窗口每次渲染现取，轮询推进窗口无须重建），
 * `zoomable`（= 停轮询）切换控制器的缩放开关——轮询中视图恒等于全量窗口，停轮询后窗口冻结可框选 / 平移 / 回退。
 * 头行右缘单颗**整屏钮**（2026-12-27 用户定稿「整个卡片加全局，而不是每个图表加」）：
 * 原生 Fullscreen API 把**整张 B 区卡**（两图）铺满浏览器，再点/Esc 退出；RO 自动重排图区。
 */
const props = withDefaults(
  defineProps<{
    /** 分组序列：key = `${environment}|${serverCategory}` */
    groups: Record<string, LoadingSeries[]>
    /** 要出图的环境（父组件已按关注环境配置过滤） */
    envs: string[]
    /** 当前 30 分钟窗口 */
    window: TimeWindow
    /** 可缩放（= Auto Refresh 关） */
    zoomable: boolean
    loading?: boolean
    failed?: boolean
    updatedAt?: string
  }>(),
  { loading: false, failed: false, updatedAt: '' },
)

const { t } = useI18n()

/* ===== 整屏（全屏对象=本卡整体，一颗钮，2026-12-27 用户定稿） ===== */
const cardRef = ref<InstanceType<typeof FvCard>>()
const isFs = ref(false)
const cardEl = (): HTMLElement | undefined => cardRef.value?.$el as HTMLElement | undefined

function onFsChange(): void {
  isFs.value = document.fullscreenElement === cardEl()
}

function toggleFs(): void {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void cardEl()?.requestFullscreen()
}

onMounted(() => document.addEventListener('fullscreenchange', onFsChange))
onBeforeUnmount(() => document.removeEventListener('fullscreenchange', onFsChange))

/** 服务类别固定两类（后端同样只按这两类过滤） */
const CATEGORIES = ['FAB', 'LIST'] as const

const keyOf = (env: string, category: string) => `${env}|${category}`

/* ===== 每图一个控制器：图卡就绪（拿到 echarts 实例）时才建并绑定 ===== */
const controllers = new Map<string, LoadingChartController>()
/** 整帧 option（markRaw 引用；含 formatter 函数，不进响应式深代理） */
const options = shallowRef<Record<string, EChartsCoreOption>>({})

function controllerOf(key: string): LoadingChartController {
  let ctrl = controllers.get(key)
  if (!ctrl) {
    ctrl = createLoadingChart(
      { series: () => props.groups[key] ?? [], window: () => props.window },
      {
        onOption: (option) => {
          options.value = { ...options.value, [key]: option }
        },
        // 回退/重置钮已撤（2026-12-27 用户定稿），缩放态无消费方
        onState: () => {},
      },
    )
    controllers.set(key, ctrl)
  }
  return ctrl
}

function renderAll(): void {
  for (const c of controllers.values()) c.render()
}

function applyInteractive(): void {
  for (const c of controllers.values()) {
    c.setInteractive(props.zoomable)
    c.render()
  }
}

/** 图卡 ready / dispose 事件携带的句柄形态（与 DashboardChartPanel 的 emit 载荷同构） */
type ChartApi = {
  getInstance: () => EChartsInstance | undefined
  getHost: () => HTMLElement | undefined
}

function onReady(key: string, api: ChartApi): void {
  const inst = api.getInstance()
  const host = api.getHost()
  if (!inst || !host) return
  controllerOf(key).bind(inst, host)
  controllerOf(key).setInteractive(props.zoomable)
}

function onDispose(key: string): void {
  controllers.get(key)?.unbind()
  controllers.delete(key)
}

/** 空态：该分组在窗口内一个点都没有 */
function hasData(key: string): boolean {
  return (props.groups[key] ?? []).some((s) => s.points.length > 0)
}

/* 数据 / 窗口更新 → 各图重渲染（两者同一次轮询里一起换，一个 watcher 即可） */
watch(() => [props.groups, props.window.start, props.window.end], renderAll)

/* 停轮询 ↔ 轮询：切换缩放开关（切回轮询时清空缩放层级，视图回全量窗口） */
watch(() => props.zoomable, applyInteractive)

const status = () =>
  props.failed
    ? t('monitorAlarm.dashboard.refreshFailed')
    : props.updatedAt
      ? t('monitorAlarm.dashboard.updatedAt', { time: props.updatedAt })
      : ''
</script>

<template>
  <FvCard ref="cardRef" border class="dlp">
    <!-- 「FAB / LIST Server Loading」大标题撤除（2026-12-27 用户定稿），头行=状态（左）+ 整屏钮（右） -->
    <div class="dlp__head">
      <span v-if="status()" class="dlp__status" :class="{ 'dlp__status--error': failed }">{{ status() }}</span>
      <div class="dlp__actions">
        <v-tooltip location="bottom" :text="isFs ? t('monitorAlarm.dashboard.exitFullscreen') : t('monitorAlarm.dashboard.fullscreen')">
          <template #activator="{ props: tip }">
            <FvIconButton
              v-bind="tip"
              :icon="isFs ? 'fas fa-compress' : 'fas fa-expand'"
              :label="isFs ? t('monitorAlarm.dashboard.exitFullscreen') : t('monitorAlarm.dashboard.fullscreen')"
              @click="toggleFs"
            />
          </template>
        </v-tooltip>
      </div>
    </div>

    <div class="dlp__cards">
      <!-- 类别卡层撤除（2026-12-27 用户定稿）：DashboardChartPanel 外壳自带描边卡，
           再套 FvCard 即双层框——图卡直接落进图列 -->
      <template v-if="envs.length">
        <template v-for="cat in CATEGORIES" :key="cat">
          <DashboardChartPanel
            v-for="env in envs"
            :key="keyOf(env, cat)"
            :title="`${env} ${cat} ${t('monitorAlarm.dashboard.serverLoading')}`"
            :option="options[keyOf(env, cat)]"
            :loading="loading"
            :empty="!hasData(keyOf(env, cat))"
            @ready="onReady(keyOf(env, cat), $event)"
            @dispose="onDispose(keyOf(env, cat))"
            @resize="renderAll"
            @theme-change="renderAll"
          />
        </template>
      </template>
      <div v-else class="dlp__empty">
        {{ loading ? '' : t('monitorAlarm.dashboard.noData') }}
      </div>
    </div>
  </FvCard>
</template>

<style scoped>
/* B 区卡吃满余高（2026-12-27 用户定稿：首页滚动只发生在本卡图列内部） */
.dlp {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 12px 12px;
  border-radius: var(--vui-radius-s);
  overflow: hidden;
}

.dlp__head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
}

.dlp__actions {
  margin-left: auto;
}

/* 整屏态：卡片铺满浏览器、底色随主题；两图各吃半屏高（host 行内 240 需 !important 压过） */
.dlp:fullscreen {
  border-radius: 0;
  padding: 16px 20px 20px;
  background: var(--vui-bg-container);
}

.dlp:fullscreen .dlp__cards {
  grid-auto-rows: minmax(0, 1fr);
  overflow: hidden;
}

.dlp:fullscreen :deep(.dash-chart) {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.dlp:fullscreen :deep(.dash-chart__host) {
  flex: 1 1 auto;
  height: auto !important;
}

.dlp__head {
  display: flex;
  align-items: center;
  gap: 12px;
}

/* 更新时间靠左（2026-12-27 用户定稿） */
.dlp__status {
  font-size: 12px;
  color: var(--vui-text-secondary);
}

.dlp__status--error {
  color: var(--vui-error);
}

/* 两张类别卡各占一整行（2026-12-27 用户定稿：FAB / LIST 拆两行、每图独立成行）；
   本列是首页唯一纵向滚动区 */
.dlp__cards {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-auto-rows: max-content;
  grid-template-columns: 1fr;
  gap: 10px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

/* 环境列表为空的整卡空态：水平居中（2026-12-27 用户定稿；图卡遮罩空态本已居中） */
.dlp__empty {
  padding: 24px 10px;
  text-align: center;
  font-size: 13px;
  color: var(--vui-text-secondary);
}
</style>
