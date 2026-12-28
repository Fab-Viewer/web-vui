<script setup lang="ts">
// KeepAlive 缓存名=路由名（registry 派生口径，FvMainLayout include 按此匹配；改功能 URL 须同步）
defineOptions({ name: 'performance-report-rule-daily' })
// 模块 3 · doc 02 MES Rule 性能报告（S3 实施，2026-12-15）：
// Single/Multi 双模式（doc §2.3，驱动 Rule Name 输入形态与 Chart Base On 显隐）+
// 图表表格同源零请求（doc §4.3：图表恒为「表格当前已加载全部行」快照，触底追加批次后整体重绘）+
// 11 列游标逐批表（doc §5.1，FvTable infinite 承接触底续页——游标契约经「合成 pageContent.totalPage」
// 消费侧适配，组件零改动，D4 定稿）。图 = 类目轴双 Y 轴（doc §四：左=请求数量/右=耗时秒）：
// Single 柱(Count)+7 折线（§4.1）、Multi 一 Rule 一线取 Chart Base On 对应列（§4.2，不显示柱）。
// Export 导出表格已加载行（doc §六，纯前端）。
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { fetchRuleDailyPage } from '@/api/telemetry-hub/requests/ruleDailyRequest'
import { fetchMiscEnvList } from '@/api/telemetry-hub/requests/systemMiscRequest'
import type { MESRuleDailySummaryDto } from '@/api/telemetry-hub/types/ruleDailyTypes'
import FvAlertStrip from '@/shared/components/FvAlertStrip.vue'
import FvCard from '@/shared/components/FvCard.vue'
import FvMenuList from '@/shared/components/FvMenuList.vue'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvRadio from '@/shared/components/FvRadio.vue'
import FvRadioGroup from '@/shared/components/FvRadioGroup.vue'
import FvSearchButton from '@/shared/components/FvSearchButton.vue'
import FvTable from '@/shared/components/FvTable.vue'
import FvTableHeader from '@/shared/components/FvTableHeader.vue'
import FvTextSelect from '@/shared/components/FvTextSelect.vue'
import FvTextInput from '@/shared/components/FvTextInput.vue'
import FvTimer from '@/shared/components/FvTimer.vue'
import { linkTimeRange, minutesAgo, nowMinute, toApiTime14, validateTimeRange } from '@/shared/utils/time'
import type { EChartsCoreOption } from 'echarts/core'

import ChartPanel from '../components/ChartPanel.vue'
import { exportRowsToExcel } from '../utils/excel'

/** 跨度上限（doc 02 §2.4：≤ 30 天，同 doc 01/04/05） */
const MAX_SPAN_DAYS = 30
/** 8 个耗时列字段（秒；列序固定 Sum→P50，模板 v-for 渲染） */
const COST_COLS = ['sum', 'average', 'min', 'max', 'p98', 'p95', 'p90', 'p50'] as const
/** 耗时列显示：秒、3 位小数（ServerRuleReportView.fmt 同口径） */
const fmt = (v: number | undefined): string => (v == null ? '' : (Math.round(v * 1000) / 1000).toString())
/** 行日期 wire8（yyyyMMdd）→ 'YYYY-MM-DD' 展示（2026-12-28 用户定稿：对齐模块1 表格时间格式；
 *  wire 只转展示、导出仍取原值——doc01 Top 500 fmtWire14 同口径） */
function fmtDate8(v: string): string {
  return v.length === 8 ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` : v
}

const { t } = useI18n()

/* ===== 搜索条件 ===== */
const start = ref(minutesAgo(60))
const end = ref(nowMinute())
// 时间对自动联动（2026-12-28 用户定稿）：改开始超上限（30 天）→ 结束=开始+上限；改结束超限 → 开始=结束−上限
linkTimeRange(start, end, MAX_SPAN_DAYS * 24 * 60)
const env = ref('')
const envItems = ref<string[]>([])
const mode = ref<'single' | 'multi'>('single')
const ruleNameInput = ref('')
/** Chart Base On：前端写死 8 值（doc §2.2），对应表格 8 个耗时列（§5.2） */
const CHART_BASE_KEYS = ['SUM', 'AVERAGE', 'MAX', 'P98', 'P95', 'P90', 'P50', 'MIN'] as const
type ChartBaseKey = (typeof CHART_BASE_KEYS)[number]
const chartBaseOn = ref<ChartBaseKey>(CHART_BASE_KEYS[0])
/** 菜单项=col 译名（随界面语言翻译），当前项挂勾选（2026-12-28 用户定稿：FvMenuList 菜单格式
 *  替代下拉字段——平时只显示粗体的当前值文字，点击开菜单选择，默认第一项 SUM） */
const baseLabel = (k: ChartBaseKey) => t(`perfReport.ruleDaily.col.${k.toLowerCase()}`)
const chartBaseMenuItems = computed(() =>
  CHART_BASE_KEYS.map((k) => ({ key: k, label: baseLabel(k), active: chartBaseOn.value === k })),
)
const CHART_BASE_FIELD: Record<ChartBaseKey, keyof MESRuleDailySummaryDto> = {
  SUM: 'sum',
  AVERAGE: 'average',
  MAX: 'max',
  P98: 'p98',
  P95: 'p95',
  P90: 'p90',
  P50: 'p50',
  MIN: 'min',
}

const timeIssues = computed(() => validateTimeRange(start.value, end.value, MAX_SPAN_DAYS))
function issueMsg(field: 'start' | 'end'): string[] {
  return timeIssues.value
    .filter((i) => i.field === field || i.field === 'both')
    .map((i) => t(i.key, i.params ?? {}))
}
/** Rule Names：Single=单值（禁逗号）/ Multi=逗号拆分（doc §2.3，前端拆好传 ruleNames[]） */
const ruleNames = computed(() =>
  mode.value === 'single' ? [ruleNameInput.value.trim()].filter((s) => s.length > 0) : ruleNameInput.value.split(',').map((s) => s.trim()).filter((s) => s.length > 0),
)
const ruleNameIssue = computed(() => {
  if (ruleNames.value.length > 0) return []
  return [t('perfReport.ruleDaily.ruleNameRequired')]
})
const singleCommaIssue = computed(() =>
  mode.value === 'single' && ruleNameInput.value.includes(',')
    ? [t('perfReport.ruleDaily.singleOnly')]
    : [],
)
const canSearch = computed(
  () => timeIssues.value.length === 0 && !!env.value && ruleNames.value.length > 0 && singleCommaIssue.value.length === 0,
)
// 环境未选实时红 Hint（2026-12-28 用户点名补齐，TXN 负载页 envIssues 同口径——红星+Hint+钮禁用三件套齐）
const envIssues = computed(() => (!env.value ? [t('perfReport.common.environmentRequired')] : []))

/* ===== 表格（游标逐批 → FvTable infinite 适配） ===== */
interface DailyRow extends MESRuleDailySummaryDto {
  /** 行唯一键（FvTable infinite 累积对齐用） */
  _key: string
}
const tableRows = shallowRef<DailyRow[]>([])
const accumulated = shallowRef<DailyRow[]>([])
const cursorNext = ref('')
const tablePageIndex = ref(1)
const tablePageContent = ref<{ total: number; totalPage: number; pageIndex: number; pageSize: number } | null>(null)
const loading = ref(false)
const errText = ref('')
const searched = ref(false)
const searchEpoch = ref(0)

async function loadBatch(pageIndex: number): Promise<void> {
  if (loading.value) return
  const cursor = pageIndex === 1 ? '' : cursorNext.value
  if (pageIndex > 1 && !cursor) return // 已取完（cursor 空串）
  loading.value = true
  try {
    const resp = await fetchRuleDailyPage({
      cursor,
      startTime: toApiTime14(start.value),
      endTime: toApiTime14(end.value),
      environment: env.value,
      ruleNames: ruleNames.value,
    })
    const batch: DailyRow[] = resp.contents.map((r) => ({ ...r, _key: `${r.date}|${r.ruleName}` }))
    tableRows.value = batch
    cursorNext.value = resp.cursor
    accumulated.value = pageIndex === 1 ? batch : [...accumulated.value, ...batch]
    // 合成 pageContent：totalPage = 游标非空 ? 下一页 : 本页（=还有下一页的唯一判定源）
    tablePageContent.value = {
      total: accumulated.value.length,
      totalPage: resp.cursor ? pageIndex + 1 : pageIndex,
      pageIndex,
      pageSize: batch.length,
    }
    errText.value = ''
  } catch (e) {
    errText.value = (e as Error)?.message || t('perfReport.ruleDaily.loadFailed')
  } finally {
    loading.value = false
  }
}

function search(): void {
  if (!canSearch.value || loading.value) return
  searched.value = true
  searchEpoch.value++
  tablePageIndex.value = 1
  cursorNext.value = ''
  // 先清行再清 pageContent——FvTable infinite 守卫按「有数据而缺 pageContent」报警
  tableRows.value = []
  accumulated.value = []
  tablePageContent.value = null
  void loadBatch(1)
}

/** FvTable 触底 → update:page-index（+1）→ 回写页码 + 用上次游标续拉（v-model 契约要求回写） */
function onPageIndexChange(idx: number): void {
  tablePageIndex.value = idx
  void loadBatch(idx)
}

onMounted(() => {
  fetchMiscEnvList().then((v) => (envItems.value = v)).catch(() => {})
})

/* ===== 图表（表格同源：accumulated 全量重绘，§4.3） ===== */
const chartOption = shallowRef<EChartsCoreOption>()

const LINE_SERIES = [
  { key: 'average', color: '#3b82c4' },
  { key: 'min', color: '#2f9dc4' },
  { key: 'max', color: '#c43b6e' },
  { key: 'p98', color: '#c47b3b' },
  { key: 'p95', color: '#8a5ac2' },
  { key: 'p90', color: '#c4b13b' },
  { key: 'p50', color: '#3bc4a0' },
] as const

function buildChartOption(): void {
  const rows = accumulated.value
  if (rows.length === 0) {
    chartOption.value = undefined
    return
  }
  const primary = getComputedStyle(document.documentElement).getPropertyValue('--vui-primary').trim() || '#2f7d5a'
  const textSec = getComputedStyle(document.documentElement).getPropertyValue('--vui-text-secondary').trim() || '#6a6a6a'
  const split = getComputedStyle(document.documentElement).getPropertyValue('--vui-split').trim() || '#eee'
  const tooltipBg = getComputedStyle(document.documentElement).getPropertyValue('--vui-tooltip-bg').trim() || '#5a5a5a'
  if (mode.value === 'single') {
    // Single：x=日期升序（单 Rule 每天一行），柱=Count（左轴）+7 耗时线（右轴 Time Cost，2026-12-27 用户定稿右轴名）
    const dates = [...rows].sort((a, b) => a.date.localeCompare(b.date)).map((r) => r.date)
    const fmtDate = (d: string) => `${d.slice(4, 6)}-${d.slice(6, 8)}`
    const chart: EChartsCoreOption = {
      animation: false,
      grid: { left: 48, right: 48, top: 36, bottom: 28 },
      legend: { top: 2, textStyle: { color: textSec, fontSize: 12 }, itemWidth: 12, itemHeight: 8 },
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: tooltipBg,
        borderWidth: 0,
        textStyle: { color: '#ffffff', fontSize: 12 },
      },
      xAxis: { type: 'category', data: dates.map(fmtDate), axisLabel: { color: textSec, fontSize: 11 } },
      yAxis: [
        { type: 'value', name: t('perfReport.ruleDaily.col.count'), minInterval: 1, nameTextStyle: { color: textSec }, axisLabel: { color: textSec, fontSize: 11 }, splitLine: { lineStyle: { color: split } } },
        { type: 'value', name: t('perfReport.ruleDaily.costTime'), nameTextStyle: { color: textSec }, axisLabel: { color: textSec, fontSize: 11 }, splitLine: { show: false } },
      ],
      series: [
        { name: t('perfReport.ruleDaily.col.count'), type: 'bar', yAxisIndex: 0, itemStyle: { color: primary }, data: rows.map((r) => r.count), barMaxWidth: 26 },
        ...LINE_SERIES.map((s) => ({
          name: t(`perfReport.ruleDaily.col.${s.key}`),
          type: 'line',
          yAxisIndex: 1,
          showSymbol: false,
          lineStyle: { width: 1.5 },
          itemStyle: { color: s.color },
          data: rows.map((r) => r[s.key]),
        })),
      ],
    }
    chartOption.value = chart
    return
  }
  // Multi：无柱；每 Rule 一条线，取 Chart Base On 对应表格列值（doc §4.2）
  const field = CHART_BASE_FIELD[chartBaseOn.value]
  const dates = [...new Set(rows.map((r) => r.date))].sort()
  const ruleList = [...new Set(rows.map((r) => r.ruleName))]
  const palette = ['#3b82c4', '#c47b3b', '#8a5ac2', '#c43b6e', '#2f9dc4', '#c4b13b', '#5a6ac4', '#3bc4a0', '#b45a3b', '#7a7a8c']
  const byCell = new Map(rows.map((r) => [`${r.date}|${r.ruleName}`, r]))
  const chart: EChartsCoreOption = {
    animation: false,
    grid: { left: 48, right: 48, top: 36, bottom: 28 },
    legend: { top: 2, textStyle: { color: textSec, fontSize: 12 }, itemWidth: 12, itemHeight: 8 },
    tooltip: {
      trigger: 'axis',
      confine: true,
      backgroundColor: tooltipBg,
      borderWidth: 0,
      textStyle: { color: '#ffffff', fontSize: 12 },
    },
    xAxis: { type: 'category', data: dates.map((d) => `${d.slice(4, 6)}-${d.slice(6, 8)}`), axisLabel: { color: textSec, fontSize: 11 } },
    yAxis: [
      // 右轴名 = 耗时(Cost Time) + 当前 Chart Base On 译名（2026-12-28 用户定稿统一 Cost Time 并随语言翻译；watch chartBaseOn 会同源重绘）
      { type: 'value', name: `${t('perfReport.ruleDaily.costTime')} (${t(`perfReport.ruleDaily.col.${chartBaseOn.value.toLowerCase()}`)})`, nameTextStyle: { color: textSec }, axisLabel: { color: textSec, fontSize: 11 }, splitLine: { lineStyle: { color: split } } },
    ],
    series: ruleList.map((name, i) => ({
      name,
      type: 'line',
      showSymbol: false,
      lineStyle: { width: 1.5 },
      itemStyle: { color: palette[i % palette.length] },
      data: dates.map((d) => byCell.get(`${d}|${name}`)?.[field] ?? null),
    })),
  }
  chartOption.value = chart
}

// 同源重绘：已加载行变化（新批追加）或模式/基值切换（纯前端即时，doc §2.3.1 同理）→ 整帧重建
watch([accumulated, mode, chartBaseOn], () => buildChartOption(), { flush: 'post' })

// 切换 Single/Multi = 重置查询上下文（2026-12-27 用户定稿）：清 Rule Name 输入值与下方卡片数据，
// 结果卡回「暂无数据」空态（accumulated 清空即触发上面的同源重绘与 v-if 分支）
watch(mode, () => {
  ruleNameInput.value = ''
  searched.value = false
  errText.value = ''
  searchEpoch.value++
  tablePageIndex.value = 1
  cursorNext.value = ''
  tableRows.value = []
  accumulated.value = []
  tablePageContent.value = null
})

/* ===== Export（表格当前已加载行，doc §六） ===== */
async function exportExcel(): Promise<void> {
  await exportRowsToExcel({
    sheetName: 'rule_daily',
    columns: [
      { header: 'Date', value: (r) => r.date },
      { header: 'Rule Name', value: (r) => r.ruleName },
      { header: 'Count', value: (r) => r.count },
      { header: 'Sum', value: (r) => r.sum },
      { header: 'Average', value: (r) => r.average },
      { header: 'Min', value: (r) => r.min },
      { header: 'Max', value: (r) => r.max },
      { header: 'P98', value: (r) => r.p98 },
      { header: 'P95', value: (r) => r.p95 },
      { header: 'P90', value: (r) => r.p90 },
      { header: 'P50', value: (r) => r.p50 },
    ],
    rows: accumulated.value,
    fileName: t('perfReport.ruleDaily.exportName'),
  })
}
</script>

<template>
  <div class="vui-fill prd-page">
    <!-- 搜索卡：必填只对可见控件生效（doc §2.4——Single 下 Chart Base On 隐藏不校验） -->
    <FvCard border class="prd-search">
      <!-- 查询卡两行（2026-12-27 用户定稿）：行1=五等分、开始/结束/环境占前三格；
           行2=Single/Multi 开关 + Rule Name 吃满余宽 + 查询钮紧跟其后。
           Chart Base On 已迁入结果卡右上角（同日定稿），本卡不再放 -->
      <v-form class="prd-search__form" @submit.prevent="search">
        <div class="prd-row1">
          <FvTimer
            v-model="start"
            mode="datetime"
            precision="minute"
            required
            :label="t('perfReport.common.startTime')"
            :error-messages="issueMsg('start')"
          />
          <FvTimer
            v-model="end"
            mode="datetime"
            precision="minute"
            required
            :label="t('perfReport.common.endTime')"
            :error-messages="issueMsg('end')"
          />
          <FvTextSelect v-model="env" :items="envItems" :label="t('perfReport.common.environment')" required :error-messages="envIssues" />
        </div>
        <div class="prd-row2">
          <div class="prd-row2__mode">
            <FvRadioGroup v-model="mode" inline>
              <FvRadio value="single" :label="t('perfReport.common.singleMode')" />
              <FvRadio value="multi" :label="t('perfReport.common.multiMode')" />
            </FvRadioGroup>
          </div>
          <FvTextInput
            class="prd-row2__rule"
            v-model="ruleNameInput"
            :label="t('perfReport.common.ruleName')"
            required
            :error-messages="[...ruleNameIssue, ...singleCommaIssue]"
            :placeholder="mode === 'multi' ? t('perfReport.ruleDaily.multiPlaceholder') : ''"
          />
          <FvSearchButton :disabled="!canSearch || loading" :loading="loading" />
        </div>
      </v-form>
    </FvCard>

    <FvAlertStrip v-if="errText" kind="error" :text="errText" class="prd-error" />

    <!-- 结果卡（2026-12-27 用户定稿）：查询出结果前只显示「暂无数据」，图表与表格都不渲染；
         有结果后上半图表区 + 下半表格区（doc §三），表格四边 5px 外边距（同 05 汇总卡方案） -->
    <FvCard border class="prd-result">
      <div v-if="!accumulated.length" class="prd-result__empty">{{ t('perfReport.common.noData') }}</div>
      <template v-else>
        <div class="prd-result__chart">
          <ChartPanel
            :key="`chart-${searchEpoch}`"
            :title="''"
            file-name="rule-daily"
            :height="300"
            :option="chartOption"
          >
            <!-- Chart Base On（2026-12-28 用户定稿改菜单格式）：与下载钮同排、图头左缘（与图表左缘对齐）；
                 触发器=粗体当前值文字（FvNormalButton text 档），FvMenuList 弹菜单、当前项勾选；
                 默认第一项、仅 Multi 态 -->
            <template v-if="mode === 'multi'" #head-left>
              <FvMenuList
                :items="chartBaseMenuItems"
                location="bottom start"
                @select="chartBaseOn = $event as ChartBaseKey"
              >
                <template #activator="{ props: menuProps }">
                  <FvNormalButton
                    v-bind="menuProps"
                    variant="text"
                    color="primary"
                    size="small"
                    class="prd-result__base"
                  >
                    {{ baseLabel(chartBaseOn) }}
                  </FvNormalButton>
                </template>
              </FvMenuList>
            </template>
          </ChartPanel>
        </div>
        <div class="prd-result__table">
          <FvTable
            :data="tableRows"
            :loading="loading"
            :page-content="tablePageContent"
            infinite
            row-key="_key"
            :page-index="tablePageIndex"
            @update:page-index="onPageIndexChange"
          >
            <!-- 日期列（2026-12-28 用户定稿）：wire8 只转展示，格式对齐模块1 表格时间（Top 500 同口径） -->
            <FvTableHeader :title="t('perfReport.ruleDaily.col.date')" data-key="date" header-type="custom">
              <template #default="{ item }">
                <span class="vui-mono text-no-wrap">{{ fmtDate8((item as MESRuleDailySummaryDto).date) }}</span>
              </template>
            </FvTableHeader>
            <FvTableHeader :title="t('perfReport.ruleDaily.col.ruleName')" data-key="ruleName" />
            <FvTableHeader :title="t('perfReport.ruleDaily.col.count')" data-key="count" align="end" />
            <!-- 8 个耗时列（秒）：fmt 3 位小数（真实后端 average 为完整浮点，2026-12-23 联调；ServerRuleReportView 同口径） -->
            <FvTableHeader
              v-for="k in COST_COLS"
              :key="k"
              :title="t(`perfReport.ruleDaily.col.${k}`)"
              :data-key="k"
              header-type="custom"
              align="end"
            >
              <template #default="{ item }">
                {{ fmt((item as MESRuleDailySummaryDto)[k]) }}
              </template>
            </FvTableHeader>
          </FvTable>
          <div class="prd-result__foot">
            <FvNormalButton :disabled="accumulated.length === 0" @click="exportExcel">
              {{ t('perfReport.ruleDaily.export') }}
            </FvNormalButton>
          </div>
        </div>
      </template>
    </FvCard>
  </div>
</template>

<style scoped>
.prd-page {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-height: 0;
}
.prd-search {
  flex: 0 0 auto;
}
.prd-search__form {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
}
/* 行1：五等分（TXN 搜索卡定式），三控件占前三格、列距 8px 容得下 FvTimer 内容宽 189px；
   Chart Base On 占 4~5 格（临时位） */
.prd-row1 {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  align-items: end;
  gap: 12px 8px;
}
/* 行2：开关 + Rule Name 吃满余宽 + 查询钮紧跟其后，钮与输入框底缘对齐 */
.prd-row2 {
  display: flex;
  align-items: flex-end;
  gap: 8px;
}
.prd-row2__rule {
  flex: 1 1 auto;
  min-width: 0;
}
/* 开关垂直居中于输入框控制区：输入框=24px 上置 Label 区+36px 控制高，
   容器同高 60px、上垫 24px 后居中（模块1 深度检索开关同法） */
.prd-row2__mode {
  display: flex;
  align-items: center;
  box-sizing: border-box;
  height: 60px;
  padding-top: 24px;
  flex: 0 0 auto;
}
/* 栅格/横排轨距由 gap 单一承担：字段外距归零（tokens 3/3/7 会撑轨、抬底缘） */
.prd-row1 > .fv-timer,
.prd-row1 > .fv-text-select,
.prd-row2__rule {
  margin: 0;
}
@media (max-width: 1279px) {
  .prd-row1 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
.prd-error {
  flex: 0 0 auto;
}
.prd-result {
  flex: 1 1 auto;
  min-height: 280px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.prd-result__empty {
  flex: 1 1 auto;
  display: grid;
  place-items: center;
  font-size: 13px;
  color: var(--vui-text-secondary);
}
/* Chart Base On 菜单触发器（2026-12-28 用户定稿）：仅粗体文字、无字段壳 */
.prd-result__base {
  flex: 0 0 auto;
  font-weight: 600;
}
.prd-result__chart {
  flex: 0 0 auto;
  /* 与表格左右缘对齐（同 5px 内距，2026-12-27 用户定稿）；底 5px 作图-表间距 */
  margin: 0 5px 5px;
}
.prd-result__table {
  flex: 1 1 auto;
  min-height: 200px;
  display: flex;
  flex-direction: column;
}
/* 表格四边 5px 外边距（参考 05 关键字告警汇总表格，2026-12-27 用户定稿） */
.prd-result__table > :first-child {
  flex: 1 1 auto;
  min-height: 0;
  margin: 5px;
}
.prd-result__foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 12px 10px;
}
</style>
