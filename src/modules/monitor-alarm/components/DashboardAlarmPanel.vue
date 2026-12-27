<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTheme } from 'vuetify'

import FvTable from '@/shared/components/FvTable.vue'
import FvTableHeader from '@/shared/components/FvTableHeader.vue'
import FvCard from '@/shared/components/FvCard.vue'
import FvSwitch from '@/shared/components/FvSwitch.vue'

import type { DashboardAlarmCountDto } from '@/api/telemetry-hub/types/dashboardTypes'

/**
 * 监控 Dashboard · A 区「未解决报警」（模块2 · 07 §二，2026-12-24）：
 * 顶部各等级数量（= 下方明细表对应等级列的合计，前端自行汇总、缺失等级补 0）+ `Alarm Detail` 开关
 * （默认关）展开「Environment × Function」明细表，列 = 每个等级一列。
 * - 等级列动态：由父组件给的 priorities（priority/list 候选、字符排序）决定；候选拉取失败时退用
 *   计数返回里出现过的等级——配几个等级就出几列 / 几个数；
 * - 数据 / 轮询 / 失败态归父组件 MonitorDashboard，本组件只展示。
 */
const props = withDefaults(
  defineProps<{
    /** 等级候选（已按字符排序）；空数组 = 候选拉取失败，退用返回数据里出现过的等级 */
    priorities: string[]
    rows: DashboardAlarmCountDto[]
    loading?: boolean
    /** 最近一次抓取失败（保留上一次的数据不空窗） */
    failed?: boolean
    /** 最近一次成功抓取的时刻文案（HH:mm:ss）；空 = 尚未成功过 */
    updatedAt?: string
  }>(),
  { loading: false, failed: false, updatedAt: '' },
)

const { t } = useI18n()

/* ===== 等级图钉（2026-12-27 用户定稿：数字卡的条状徽标换定位图标造型、数字放大） =====
   色板与 AlarmPriorityBadge（表格列）同源：P1 error / P2 warning / P3 yellow-darken-2 / P4 grey。
   error/warning 经 useTheme 解析当前主题实际色值（随明暗切换）；黄/灰是 Vuetify Material 静态色板档、
   不在主题 colors 里（chip 由 Vuetify 内部解析），图钉自绘取同值静态 hex */
const theme = useTheme()
const PRIORITY_THEME_COLORS: Record<string, string> = { P1: 'error', P2: 'warning' }
const PRIORITY_STATIC_COLORS: Record<string, string> = { P3: '#F9A825', P4: '#9E9E9E' }
/** 浅底（黄/灰）配深字、深底（红/橙）配白字，对照 AlarmPriorityBadge chip 的 Vuetify 对比度取色 */
const DARK_TEXT_PRIORITIES = new Set(['P3', 'P4'])

function pinStyle(priority: string): Record<string, string> {
  const themeName = theme.name.value ?? 'light'
  // Vuetify ThemeDefinition.colors 的 Color 联合含 HSV 对象，取 CSS 用统一转字符串
  const colors: Record<string, unknown> = theme.themes.value[themeName]?.colors ?? {}
  const themed = PRIORITY_THEME_COLORS[priority]
  const bg = themed ? String(colors[themed] ?? '#9E9E9E') : (PRIORITY_STATIC_COLORS[priority] ?? '#9E9E9E')
  return { background: bg, color: DARK_TEXT_PRIORITIES.has(priority) ? '#060D11' : '#FFFFFF' }
}

/** Alarm Detail 开关：默认关闭（表格默认收起） */
const detail = ref(false)

/** 等级列：候选项优先，否则取返回数据里出现过的等级；一律按等级名字符排序 */
const columns = computed<string[]>(() => {
  const src = props.priorities.length
    ? props.priorities
    : [...new Set(props.rows.flatMap((r) => r.counts.map((c) => c.priority)))]
  return [...src].sort()
})

function countOf(row: DashboardAlarmCountDto, priority: string): number {
  return row.counts.find((c) => c.priority === priority)?.count ?? 0
}

/** 顶部某等级数量 = 各行该等级之和（接口 counts 只含 > 0 的等级，没出现的按 0） */
function totalOf(priority: string): number {
  return props.rows.reduce((sum, r) => sum + countOf(r, priority), 0)
}

/** 状态行：刷新失败 / 更新于何时（弱文本，不弹窗——轮询每 30s 一次，弹窗会刷屏） */
const status = computed(() =>
  props.failed
    ? t('monitorAlarm.dashboard.refreshFailed')
    : props.updatedAt
      ? t('monitorAlarm.dashboard.updatedAt', { time: props.updatedAt })
      : '',
)
</script>

<template>
  <FvCard border class="dap">
    <!-- 关注环境 / Auto Refresh 已独立成卡（2026-12-27 用户定稿），本卡头行回归标题+状态+明细开关 -->
    <div class="dap__head">
      <span class="dap__title">{{ t('monitorAlarm.dashboard.alarmTitle') }}</span>
      <span v-if="status" class="dap__status" :class="{ 'dap__status--error': failed }">{{ status }}</span>
      <FvSwitch v-model="detail" class="dap__switch" :label="t('monitorAlarm.dashboard.alarmDetail')" />
    </div>

    <!-- 顶部数字：每个等级一个等分格（列数=等级数，2026-12-27 用户定稿），没报警补 0；
         格内=定位图钉（等级字居中）+ 大号计数 -->
    <div v-if="columns.length" class="dap__tiles" :style="{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }">
      <div v-for="p in columns" :key="p" class="dap__tile">
        <span class="dap__pin" :style="pinStyle(p)"><span class="dap__pin-text">{{ p }}</span></span>
        <span class="dap__count vui-numeric">{{ totalOf(p) }}</span>
      </div>
    </div>
    <div v-else class="dap__empty">{{ loading ? '' : t('monitorAlarm.dashboard.noData') }}</div>

    <!-- 明细表：Environment × Function 一行；每个等级一列，格内缺的等级补 0 -->
    <div v-if="detail" class="dap__table">
      <FvTable :data="rows" :loading="loading">
        <FvTableHeader :title="t('monitorAlarm.alarmView.environment')" data-key="environment" />
        <FvTableHeader :title="t('monitorAlarm.dashboard.function')" data-key="function" />
        <!-- 等级列须带 data-key：FvTable 列收集按 key 取舍（无 key 的非操作列被丢弃） -->
        <template v-for="p in columns" :key="p">
          <FvTableHeader :title="p" :data-key="p" header-type="custom">
            <template #default="{ item }">
              <span class="vui-numeric">{{ countOf(item as DashboardAlarmCountDto, p) }}</span>
            </template>
          </FvTableHeader>
        </template>
      </FvTable>
    </div>
  </FvCard>
</template>

<style scoped>
.dap {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 12px 12px;
  border-radius: var(--vui-radius-s);
}

.dap__head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.dap__title {
  font-size: 14px;
  font-weight: 600;
  color: var(--vui-text);
}

.dap__status {
  font-size: 12px;
  color: var(--vui-text-secondary);
}

.dap__status--error {
  color: var(--vui-error);
}

.dap__switch {
  margin-left: auto;
}

/* 等分栅格：轨道数=等级数（模板内联 grid-template-columns），每格吃满所在轨 */
.dap__tiles {
  display: grid;
  gap: 8px;
}

.dap__tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--vui-border);
  border-radius: var(--vui-radius-s);
  background: var(--vui-bg-container);
}

/* 定位图钉：圆头尖底（左下直角旋转 -45° 成尖端），内文反转回正 */
.dap__pin {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 50% 50% 50% 0;
  transform: rotate(-45deg);
  box-shadow: 0 1px 3px rgb(0 0 0 / 25%);
}

.dap__pin-text {
  transform: rotate(45deg);
  font-size: 14px;
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.dap__count {
  font-size: 32px;
  font-weight: 700;
  line-height: 40px;
  color: var(--vui-text);
}

.dap__empty {
  padding: 12px 0;
  font-size: 13px;
  color: var(--vui-text-secondary);
}

.dap__table {
  display: flex;
  flex-direction: column;
}
</style>
