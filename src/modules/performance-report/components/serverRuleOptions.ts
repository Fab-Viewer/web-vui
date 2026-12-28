import type { EChartsCoreOption } from 'echarts/core'

import type { CostBreakDownDto } from '@/api/telemetry-hub/types/types'
import type {
  MESServerCostDistDto,
  MESServerRuleCalRateDto,
  MESServerRulePerDto,
} from '@/api/telemetry-hub/types/serverRuleTypes'

import { cssVar } from '../utils/echarts'

/**
 * doc 01（MES 服务性能报告）三块图的 option 构建器（纯函数，S4 实施）：
 * - 左饼：接口 2 五档 count÷totalCount 占比（§3.2）；
 * - 中嵌套饼：接口 1 选中行就地算，不另调接口（§3.3）——内饼=MES+Locked / Called 两片，
 *   外环=MES 自身（Total−Locked−Called）+ 每个 LOCK 对象各一片（costBreakDown 全部 LOCK 项）；
 * - 右横向比例柱：柱 1~3 + 柱 6 后端算（接口 3）、柱 4 Rule Success / 柱 5 Check Point 前端就地算
 *   （§3.4），x 轴 0~100 固定刻度、每条柱标百分比。
 * 另含 Top 500 行动态耗时列的行级展开（供 FvTable 内建三态排序按字段排，doc §5.7）。
 */

/** 左饼 5 档键 → 展示文案（bucket 枚举照 doc §7.2） */
const BUCKET_LABELS: Record<string, string> = {
  LE_1: '≤1s',
  GT_1_LE_3: '1~3s',
  GT_3_LE_10: '3~10s',
  GT_10_LE_60: '10~60s',
  GT_60: '>60s',
}

const PALETTE = ['#3b82c4', '#c47b3b', '#8a5ac2', '#c43b6e', '#2f9dc4', '#c4b13b', '#5a6ac4', '#3bc4a0', '#b45a3b', '#7a7a8c']

function baseTextColor(): { textSec: string; split: string; tooltipBg: string } {
  return {
    textSec: cssVar('--vui-text-secondary', '#6a6a6a'),
    split: cssVar('--vui-split', '#eee'),
    tooltipBg: cssVar('--vui-tooltip-bg', '#5a5a5a'),
  }
}

/** 左饼：全量 Rule 耗时占比（只吃搜索条件，常显） */
export function buildCostDistOption(dist: MESServerCostDistDto): EChartsCoreOption {
  const { textSec, tooltipBg } = baseTextColor()
  const total = Math.max(1, dist.totalCount)
  return {
    animation: false,
    tooltip: {
      trigger: 'item',
      confine: true,
      backgroundColor: tooltipBg,
      borderWidth: 0,
      textStyle: { color: '#ffffff', fontSize: 12 },
      formatter: (p: unknown) => {
        const q = p as { name: string; value: number; percent: number }
        return `${q.name}：${q.value} 条（${q.percent}%）`
      },
    },
    legend: { bottom: 0, textStyle: { color: textSec, fontSize: 12 }, itemWidth: 12, itemHeight: 8 },
    series: [
      {
        type: 'pie',
        radius: '62%',
        center: ['50%', '44%'],
        label: { show: true, formatter: '{b}\n{d}%', fontSize: 11, color: textSec },
        data: dist.buckets.map((b) => ({ name: BUCKET_LABELS[b.bucket] ?? b.bucket, value: b.count })),
      },
    ],
    // totalCount 供联动展示（占比分母）
    ...({ totalCount: total } as EChartsCoreOption),
  }
}

/** 中嵌套饼切片名（图例/标注/tooltip 共用；2026-12-28 双语批走 i18n，缺省英文） */
export interface NestedPieLabels {
  mesLocked: string
  called: string
  mes: string
  /** LOCK 对象切片名前缀（2026-12-28 用户定稿：锁 Lot / Lock Lot——与动态列表头同形式） */
  lockPrefix: string
}

/** 中嵌套饼：选中行就地算（MES+Locked / Called 内饼 + MES 自身与各 LOCK 对象外环）。
 *  配色与右图分开（2026-12-28 用户定稿）：MES 系两片改用 PALETTE[1]（原 --vui-primary 绿与右图柱同色），
 *  LOCK 外环片从 PALETTE[2] 起轮转避让内饼两片；每片占比标注对齐左饼（{b}\n{d}%）——内饼片大走
 *  inside 白字，外环走左饼同款外侧标注 + hideOverlap 防多 LOCK 片重叠 */
export function buildNestedPieOption(row: MESServerRulePerDto, labels?: Partial<NestedPieLabels>): EChartsCoreOption {
  const { textSec, split, tooltipBg } = baseTextColor()
  const L = { mesLocked: 'MES + Locked', called: 'Called', mes: 'MES', lockPrefix: 'Lock', ...labels }
  const total = Math.max(0, row.total)
  const called = Math.min(row.totalCalled, total)
  const mesLocked = Math.max(0, total - called)
  const mesSelf = Math.max(0, total - row.totalLocked - row.totalCalled)
  const lockItems = row.costBreakDown.filter((c: CostBreakDownDto) => c.item === 'LOCK')
  const innerLabel = { show: true, position: 'inside', formatter: '{b}\n{d}%', fontSize: 10, color: '#ffffff' }
  const outerLabel = { show: true, formatter: '{b}\n{d}%', fontSize: 10, color: textSec }
  return {
    animation: false,
    tooltip: {
      trigger: 'item',
      confine: true,
      backgroundColor: tooltipBg,
      borderWidth: 0,
      textStyle: { color: '#ffffff', fontSize: 12 },
      formatter: (p: unknown) => {
        const q = p as { name: string; value: number; percent: number }
        return `${q.name}：${q.value.toFixed(2)}s（${q.percent}%）`
      },
    },
    legend: { bottom: 0, textStyle: { color: textSec, fontSize: 12 }, itemWidth: 12, itemHeight: 8 },
    series: [
      {
        // 内饼（粗分）：MES+Locked 合计 vs Called 外部系统（doc §3.3）
        type: 'pie',
        radius: ['0', '42%'],
        center: ['50%', '44%'],
        label: innerLabel,
        labelLayout: { hideOverlap: true },
        data: [
          { name: L.mesLocked, value: Number(mesLocked.toFixed(2)), itemStyle: { color: PALETTE[1] } },
          { name: L.called, value: Number(called.toFixed(2)), itemStyle: { color: PALETTE[0] } },
        ],
      },
      {
        // 外环（细分）：MES 自身 + 每个 Locked 对象各一片（doc §3.3 字段换算）
        type: 'pie',
        radius: ['56%', '74%'],
        center: ['50%', '44%'],
        label: outerLabel,
        labelLayout: { hideOverlap: true },
        data: [
          { name: L.mes, value: Number(mesSelf.toFixed(2)), itemStyle: { color: PALETTE[1] } },
          ...lockItems.map((c, i) => ({
            name: `${L.lockPrefix} ${c.group}`,
            value: Number((c.summary ?? 0).toFixed(2)),
            itemStyle: { color: PALETTE[(i + 2) % PALETTE.length] },
          })),
        ],
      },
    ],
    ...({ _split: split } as EChartsCoreOption),
  }
}

/** 右横向比例柱条目名（yAxis/tooltip 共用；2026-12-28 双语批走 i18n，缺省英文） */
export interface CalRateLabels {
  countRate: string
  costRate: string
  costRateMes: string
  ruleSuccess: string
  checkPoint: string
  checkPointMes: string
}

/** 右横向比例柱：6 条（§3.4），rates=接口 3 出参（柱 1/2/3/6 后端算），柱 4/5 前端就地算 */
export function buildCalRateOption(
  serverCategory: string,
  row: MESServerRulePerDto,
  rates: MESServerRuleCalRateDto | undefined,
  labels?: Partial<CalRateLabels>,
): EChartsCoreOption {
  const { textSec, split, tooltipBg } = baseTextColor()
  const L = {
    countRate: 'Count Rate',
    costRate: 'Cost Rate',
    costRateMes: 'Cost Rate(MES)',
    ruleSuccess: 'Rule Success',
    checkPoint: 'Check Point',
    checkPointMes: 'Check Point(MES)',
    ...labels,
  }
  const pct = (v: number | undefined) => Math.round(Math.min(1, Math.max(0, v ?? 0)) * 1000) / 10
  const bars = [
    { name: `${serverCategory} ${L.countRate}`, value: pct(rates?.countRate) },
    { name: `${serverCategory} ${L.costRate}`, value: pct(rates?.costRate) },
    { name: `${serverCategory} ${L.costRateMes}`, value: pct(rates?.mesCostRate) },
    // 柱 4 Rule Success：前端算 successCount ÷ count（§3.4）
    { name: L.ruleSuccess, value: row.count > 0 ? pct(row.successCount / row.count) : 0 },
    // 柱 5 Check Point：前端直接显示接口 1 checkpoint（0~1 → %）
    { name: L.checkPoint, value: pct(row.checkpoint) },
    { name: L.checkPointMes, value: pct(rates?.checkPointMes) },
  ]
  return {
    animation: false,
    grid: { left: 8, right: 56, top: 10, bottom: 8, containLabel: true },
    tooltip: {
      trigger: 'item',
      confine: true,
      backgroundColor: tooltipBg,
      borderWidth: 0,
      textStyle: { color: '#ffffff', fontSize: 12 },
      formatter: (p: unknown) => {
        const q = p as { name: string; value: number }
        return `${q.name}：${q.value}%`
      },
    },
    xAxis: {
      type: 'value',
      min: 0,
      max: 100,
      interval: 20,
      axisLabel: { formatter: '{value}%', color: textSec, fontSize: 11 },
      splitLine: { lineStyle: { color: split } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: bars.map((b) => b.name),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: textSec, fontSize: 11 },
    },
    series: [
      {
        type: 'bar',
        barMaxWidth: 16,
        itemStyle: { color: cssVar('--vui-primary', '#2f7d5a') },
        label: { show: true, position: 'right', formatter: '{c}%', fontSize: 11, color: textSec },
        data: bars.map((b) => b.value),
      },
    ],
  }
}

/* ===== Top 500 行动态耗时列（§4.3 就地展开 / §5.7 排序字段） ===== */

/** 行上动态列字段的键（LOCK/CALL + 组名；展开后供排序与单元格取值） */
export function dynField(kind: 'LOCK' | 'CALL', group: string): string {
  return `dyn:${kind}:${group}`
}

/** 把行 costBreakDown 展开成行级字段（值=秒，已有毫秒存秒显口径已在接口出参转好） */
export function expandDynFields<T extends { costBreakDown?: CostBreakDownDto[] }>(row: T): T & Record<string, number> {
  const rec = row as unknown as Record<string, number>
  for (const c of row.costBreakDown ?? []) {
    if (c.item === 'LOCK' || c.item === 'CALL') rec[dynField(c.item, c.group)] = c.summary ?? 0
  }
  return row as T & Record<string, number>
}
