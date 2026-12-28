<script setup lang="ts">
// KeepAlive 缓存名=路由名（registry 派生口径，FvMainLayout include 按此匹配；改功能 URL 须同步）
defineOptions({ name: 'performance-report-server-rule' })
// 模块 3 · doc 01 MES 服务性能报告（S4 实施，2026-12-15，五页最重）：
// 搜索卡 5 条件（时间/Env 必填，CAT/Rule Result 选填，doc §2.2）→ Search 并行触发
// 接口 1（上表首批）+ 接口 2（左饼，常显，doc §3.5）；上表单选一行 → 接口 3（右柱后端算部分）
// + 中嵌套饼就地算（接口 1 出参，doc §3.3 不另调接口）；未选中行中/右图整块隐藏（§3.6）。
// 上表 17 列游标 100/批（FvTable infinite 游标适配同 P2）、Top 500 卡 12 列游标 50/批 + 表头三态
// 排序（FvTable 内建 sort 挂 Cost Time/已显示动态列/Hang Info——动态列值加载时展开为行字段，doc §5.7）；
// 抽屉勾选上/下表共用、确认就地重渲（§4.3）；Export 无视勾选全展开 Locked/Called（§4.6）；
// Full Log / Rule Log / Hang 弹窗走模块内复刻件（§5.5/§5.6）。
// 2026-12-28 走查批：搜索卡栅格 5 条件等分 + 查询钮紧跟 Rule Result 底缘对齐、环境未选红提示落控件、
// 未查询空态卡、列抽屉对齐模块 1 三段式、Top 500 开关移 Export 后、Top 500 卡向下延展（结果区滚动，
// 与结果卡同高 + 开启滚动至上一卡表脚的 Top 500 开关恰好露出）；Top 500 Actions more 菜单拆成表下按钮行（模块 1 结果卡同款：
// Export 软禁用｜Rule Log / Full Log 跟随 select-mode=single 行点击高亮）；Hang Info 迁模块1 口径
// （末列恒最后 + FvNormalButton tonal error「挂起 (N)」恒渲染）+ Hang 弹窗词典对齐；Top 500 时间列
// 显 'YYYY-MM-DD HH:mm:ss'（wire14 只转展示）+ TID 列 FvEllipsisCopy 20 字缩写复制 + 两表 5px 外边距
// + end-hint 拉尽尾条（模块1 结果表四件同口径）。
import { computed, nextTick, onMounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import {
  fetchServerRuleCalRate,
  fetchServerRuleCostDist,
  fetchServerRulePage,
  fetchServerRuleTop500,
} from '@/api/telemetry-hub/requests/serverRuleRequest'
import { downloadFullLog, fetchRuleInfoDetail } from '@/api/telemetry-hub/requests/ruleInfoRequest'
import { fetchMiscCallSysList, fetchMiscEnvList, fetchMiscLockObjectList, fetchMiscRuleResultList, fetchMiscServerCategoryList } from '@/api/telemetry-hub/requests/systemMiscRequest'
import type { MESServerCostDistDto, MESServerRuleCalRateDto, MESServerRulePerDto, MESServerRulePerTop500Dto } from '@/api/telemetry-hub/types/serverRuleTypes'
import FvAlertStrip from '@/shared/components/FvAlertStrip.vue'
import FvCard from '@/shared/components/FvCard.vue'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvPrimaryButton from '@/shared/components/FvPrimaryButton.vue'
import FvSearchButton from '@/shared/components/FvSearchButton.vue'
import FvSwitch from '@/shared/components/FvSwitch.vue'
import FvEllipsisCopy from '@/shared/components/FvEllipsisCopy.vue'
import FvTable from '@/shared/components/FvTable.vue'
import FvTableHeader from '@/shared/components/FvTableHeader.vue'
import FvTextSelect from '@/shared/components/FvTextSelect.vue'
import FvTextInput from '@/shared/components/FvTextInput.vue'
import FvTimer from '@/shared/components/FvTimer.vue'
import { openInteractiveDialog } from '@/shared/dialog/openInteractiveDialog'
import { usePermissionStore } from '@/app/stores/permission'
import { downloadBlob } from '@/shared/utils/download'
import { linkTimeRange, minutesAgo, nowMinute, toApiTime14, validateTimeRange } from '@/shared/utils/time'
import type { EChartsCoreOption } from 'echarts/core'

import HangDialog from '../dialogs/HangDialog.vue'
import ChartPanel from '../components/ChartPanel.vue'
import ColumnSettingsDrawer, { type PerfColumnSettings } from '../components/ColumnSettingsDrawer.vue'
import { buildCalRateOption, buildCostDistOption, buildNestedPieOption, dynField, expandDynFields } from '../components/serverRuleOptions'
import { exportRowsToExcel } from '../utils/excel'

/** 跨度上限（doc 01 §2.3：≤ 30 天；后端不拦、归前端约束） */
const MAX_SPAN_DAYS = 30
/** 上表 8 个耗时列字段（秒；列序固定 Max→STDEV，模板 v-for 渲染） */
const COST_COLS = ['max', 'p98', 'p95', 'p90', 'min', 'total', 'average', 'stdev'] as const

const { t } = useI18n()

/* ===== 权限（2026-12-28 用户定稿：日志下载两钮加控件权限，模块1 日志下载 disabled 门控同口径）=====
 * computed 保持响应——权限清单可能晚于页面挂载到位（SystemMiscView canEdit 同口径） */
const FEATURE_URL = '/performance-report/server-rule'
const permission = usePermissionStore()
const canRuleLog = computed(() => permission.hasControl(FEATURE_URL, 'performance-report.mes-server-rule.rule-log'))
const canFullLog = computed(() => permission.hasControl(FEATURE_URL, 'performance-report.mes-server-rule.full-log'))

/* ===== 搜索卡 ===== */
const start = ref(minutesAgo(60))
const end = ref(nowMinute())
// 时间对自动联动（2026-12-28 用户定稿）：改开始超上限（30 天）→ 结束=开始+上限；改结束超限 → 开始=结束−上限
linkTimeRange(start, end, MAX_SPAN_DAYS * 24 * 60)
const env = ref('')
const cat = ref('')
const ruleResult = ref('')
const envItems = ref<string[]>([])
const catItems = ref<string[]>([])
const ruleResultItems = ref<string[]>([])
const loading = ref(false)
const errText = ref('')
const searchedOnce = ref(false)
const searchEpoch = ref(0)

const timeIssues = computed(() => validateTimeRange(start.value, end.value, MAX_SPAN_DAYS))
function issueMsg(field: 'start' | 'end'): string[] {
  return timeIssues.value
    .filter((i) => i.field === field || i.field === 'both')
    .map((i) => t(i.key, i.params ?? {}))
}
const canSearch = computed(() => timeIssues.value.length === 0 && !!env.value)

/** 环境未选红提示实时落控件（2026-12-28 走查批，TXN 三页同口径：钮禁用 + 红提示说明原因） */
const envIssues = computed(() => (!env.value ? [t('perfReport.common.environmentRequired')] : []))

function searchCond() {
  return {
    startTime: toApiTime14(start.value),
    endTime: toApiTime14(end.value),
    environment: env.value,
    serverCategory: cat.value || undefined,
    ruleResult: ruleResult.value || undefined,
  }
}

/* ===== 候选下拉（sys_misc 已部署；异常静默空候选不阻断，doc §2.4） ===== */
onMounted(() => {
  fetchMiscEnvList().then((v) => (envItems.value = v)).catch(() => {})
  fetchMiscServerCategoryList().then((v) => (catItems.value = v)).catch(() => {})
  fetchMiscRuleResultList().then((v) => (ruleResultItems.value = v)).catch(() => {})
  fetchMiscLockObjectList().then((v) => (lockItems.value = v)).catch(() => {})
  fetchMiscCallSysList().then((v) => (callItems.value = v)).catch(() => {})
})

/* ===== 动态列设置（上/下表共用，doc §4.3；记忆 key 独立命名空间） ===== */
const COLS_KEY = 'performance-report.columns'
function loadCols(): PerfColumnSettings {
  try {
    const raw = localStorage.getItem(COLS_KEY)
    if (raw) {
      const p = JSON.parse(raw) as PerfColumnSettings
      return { lockObjects: Array.isArray(p.lockObjects) ? p.lockObjects : [], callSys: Array.isArray(p.callSys) ? p.callSys : [] }
    }
  } catch { /* 损坏即重置 */ }
  return { lockObjects: [], callSys: [] }
}
const columnSettings = ref<PerfColumnSettings>(loadCols())
const drawerOpen = ref(false)
const lockItems = ref<string[]>([])
const callItems = ref<string[]>([])

function applyCols(next: PerfColumnSettings): void {
  columnSettings.value = next
  localStorage.setItem(COLS_KEY, JSON.stringify(next))
}

/** 已勾选的动态列清单（两表同序渲染：先锁后调用，勾选序）；列头前缀走 i18n 对齐模块 1
 *  （2026-12-28 用户定稿：中文=锁 / 调用、英文仍 Lock / Call） */
const dynCols = computed(() => [
  ...columnSettings.value.lockObjects.map((g) => ({ kind: 'LOCK' as const, group: g, key: dynField('LOCK', g), title: `${t('perfReport.serverRule.col.lockPrefix')} ${g}` })),
  ...columnSettings.value.callSys.map((g) => ({ kind: 'CALL' as const, group: g, key: dynField('CALL', g), title: `${t('perfReport.serverRule.col.callPrefix')} ${g}` })),
])

/* ===== 左饼（接口 2，Search 并行刷新，常显 §3.2） ===== */
const distOption = shallowRef<EChartsCoreOption>()
let distReqId = 0
async function loadDist(): Promise<void> {
  const reqId = ++distReqId
  try {
    const dist: MESServerCostDistDto = await fetchServerRuleCostDist(searchCond())
    if (reqId === distReqId) distOption.value = buildCostDistOption(dist)
  } catch { /* 左饼失败静默（不阻断其他部分） */ }
}

/* ===== 上表（接口 1，游标 100/批，单选联动 §四） ===== */
interface PerRow extends MESServerRulePerDto {
  _key: string
}
const tableRows = shallowRef<PerRow[]>([])
const accumulated = shallowRef<PerRow[]>([])
const cursorNext = ref('')
const tablePageIndex = ref(1)
const tablePageContent = ref<{ total: number; totalPage: number; pageIndex: number; pageSize: number } | null>(null)
const selectedRow = ref<PerRow | null>(null)

async function loadBatch(pageIndex: number): Promise<void> {
  if (loading.value) return
  const cursor = pageIndex === 1 ? '' : cursorNext.value
  if (pageIndex > 1 && !cursor) return
  loading.value = true
  try {
    const resp = await fetchServerRulePage({ ...searchCond(), cursor })
    const batch: PerRow[] = resp.contents.map((r) => ({ ...expandDynFields(r), _key: `${r.serverCategory}|${r.ruleName}` }))
    tableRows.value = batch
    cursorNext.value = resp.cursor
    accumulated.value = pageIndex === 1 ? batch : [...accumulated.value, ...batch]
    tablePageContent.value = {
      total: accumulated.value.length,
      totalPage: resp.cursor ? pageIndex + 1 : pageIndex,
      pageIndex,
      pageSize: batch.length,
    }
    errText.value = ''
  } catch (e) {
    errText.value = (e as Error)?.message || t('perfReport.serverRule.loadFailed')
  } finally {
    loading.value = false
  }
}

function search(): void {
  if (!canSearch.value || loading.value) return
  searchedOnce.value = true
  searchEpoch.value++
  tablePageIndex.value = 1
  cursorNext.value = ''
  tableRows.value = []
  accumulated.value = []
  tablePageContent.value = null
  selectedRow.value = null
  top500Active.value = null
  void loadBatch(1)
  void loadDist()
  // Top 500：已存在有效 Search + 开关开 → 查第一批（doc §5.2 情况 2）
  if (top500Enabled.value) void loadTop500(1)
}

function onPageIndexChange(idx: number): void {
  tablePageIndex.value = idx
  void loadBatch(idx)
}

/** 选中行切换：中/右图联动（接口 3 + 就地算），解除选中整块隐藏（§3.6） */
watch(selectedRow, (row) => {
  if (row) void loadCalRate()
})

/* ===== 右柱（接口 3，选中行时刷新 §3.4/§3.5） ===== */
const calRate = shallowRef<MESServerRuleCalRateDto>()
const calRateLoading = ref(false)
let calRateReqId = 0
async function loadCalRate(): Promise<void> {
  const row = selectedRow.value
  if (!row) return
  const reqId = ++calRateReqId
  calRateLoading.value = true
  try {
    const r = await fetchServerRuleCalRate({
      ...searchCond(),
      selectedServerCategory: row.serverCategory,
      selectedRuleName: row.ruleName,
    })
    if (reqId === calRateReqId && selectedRow.value === row) calRate.value = r
  } catch {
    if (reqId === calRateReqId) calRate.value = undefined
  } finally {
    calRateLoading.value = false
  }
}

/* ===== 中/右图 option（切片/条目名走 i18n，2026-12-28 双语批） ===== */
const midOption = computed(() =>
  selectedRow.value
    ? buildNestedPieOption(selectedRow.value, {
        mesLocked: t('perfReport.serverRule.pie.mesLocked'),
        called: t('perfReport.serverRule.pie.called'),
        mes: t('perfReport.serverRule.pie.mes'),
        lockPrefix: t('perfReport.serverRule.pie.lockPrefix'),
      })
    : undefined,
)
const rightOption = computed(() =>
  selectedRow.value
    ? buildCalRateOption(selectedRow.value.serverCategory, selectedRow.value, calRate.value, {
        countRate: t('perfReport.serverRule.rate.countRate'),
        costRate: t('perfReport.serverRule.rate.costRate'),
        costRateMes: t('perfReport.serverRule.rate.costRateMes'),
        ruleSuccess: t('perfReport.serverRule.rate.ruleSuccess'),
        checkPoint: t('perfReport.serverRule.rate.checkPoint'),
        checkPointMes: t('perfReport.serverRule.rate.checkPointMes'),
      })
    : undefined,
)
const chartTitle = computed(() => (cat.value ? `${env.value} : ${cat.value}` : env.value))

/* ===== Top 500 卡（接口 4，游标 50/批；开关 4 态 §5.2） ===== */
interface TopRow extends MESServerRulePerTop500Dto {
  _key: string
}
const top500Enabled = ref(false)
const top500RuleName = ref('')
const top500Rows = shallowRef<TopRow[]>([])
const top500Accumulated = shallowRef<TopRow[]>([])
const top500CursorNext = ref('')
const top500PageIndex = ref(1)
const top500PageContent = ref<{ total: number; totalPage: number; pageIndex: number; pageSize: number } | null>(null)
const top500Loading = ref(false)

/** Top 500 卡引用：开启即滚入视口（卡片向下延展在结果区折叠线以下，2026-12-28 走查批） */
const topCard = ref<InstanceType<typeof FvCard> | null>(null)
/** 结果区滚动容器（2026-12-28 走查批）：滚动目标精算用 */
const belowEl = ref<HTMLElement | null>(null)

watch(top500Enabled, async (on) => {
  // 情况 3：未 Search 就打开 → 只显示空表不查询；情况 4：Search 后打开 → 查第一批
  if (!on || !searchedOnce.value) return
  if (top500Accumulated.value.length === 0) void loadTop500(1)
  // 开启即平滑滚动到「上一卡表脚（含 Top 500 开关）恰好露出在结果区顶缘」：
  // 纯滚到卡顶（block:'start'）会把上一卡整个顶出视口、开关不可见（2026-12-28 用户定稿）
  await nextTick()
  const below = belowEl.value
  const card = topCard.value?.$el as HTMLElement | undefined
  if (!below || !card) return
  const belowTop = below.getBoundingClientRect().top
  const cardTop = card.getBoundingClientRect().top - belowTop + below.scrollTop
  const foot = (card.previousElementSibling as HTMLElement | null)?.querySelector('.psr-table__foot') as HTMLElement | null
  const target = foot ? foot.getBoundingClientRect().top - belowTop + below.scrollTop : cardTop
  below.scrollTo({ top: target, behavior: 'smooth' })
})

function top500Cond() {
  const rn = top500RuleName.value.trim()
  return { ...searchCond(), ruleName: rn || undefined }
}

async function loadTop500(pageIndex: number): Promise<void> {
  if (top500Loading.value) return
  const cursor = pageIndex === 1 ? '' : top500CursorNext.value
  if (pageIndex > 1 && !cursor) return
  top500Loading.value = true
  try {
    const resp = await fetchServerRuleTop500({ ...top500Cond(), cursor })
    const batch: TopRow[] = resp.contents.map((r) => ({ ...expandDynFields(r), _key: r.blockId }))
    top500Rows.value = batch
    top500CursorNext.value = resp.cursor
    top500Accumulated.value = pageIndex === 1 ? batch : [...top500Accumulated.value, ...batch]
    top500PageContent.value = {
      total: top500Accumulated.value.length,
      totalPage: resp.cursor ? pageIndex + 1 : pageIndex,
      pageIndex,
      pageSize: batch.length,
    }
  } catch (e) {
    errText.value = (e as Error)?.message || t('perfReport.serverRule.loadFailed')
  } finally {
    top500Loading.value = false
  }
}

function onTop500Page(idx: number): void {
  top500PageIndex.value = idx
  void loadTop500(idx)
}

/** Refetch：按当前 Rule Name 重查第一批（§5.3） */
function refetchTop500(): void {
  if (!searchedOnce.value || top500Loading.value) return
  top500PageIndex.value = 1
  top500CursorNext.value = ''
  top500Rows.value = []
  top500Accumulated.value = []
  top500PageContent.value = null
  top500Active.value = null
  void loadTop500(1)
}

/* ===== 行动作（§5.5/§5.6）——下载入参 = Top 500 行 blockId + startTime（模块 1 新契约，2026-12-23 联调迁移） ===== */
function openHang(row: TopRow): void {
  if (row.hangCount > 0) void openInteractiveDialog(HangDialog, { blockId: row.blockId, startTime: row.startTime })
}
async function fullLog(row: TopRow): Promise<void> {
  // 接口 11：后端拼 zip（{ruleName}_{块首行时间}.zip），文件名后端定名优先
  const { blob, filename } = await downloadFullLog({ blockId: row.blockId, startTime: row.startTime })
  downloadBlob(blob, filename ?? `${row.ruleName}-fulllog.zip`)
}

/** Top 500 表下按钮行（2026-12-28 用户定稿，模块1 结果卡同款、撤 Actions 列 more 菜单）：
 *  Export 软禁用——有行即可用（外观不变、仅悬停呈禁用光标）；Rule Log / Full Log 跟随「选中行」
 *  （select-mode=single 行点击高亮、再点取消，同上表联动口径） */
const top500Active = ref<TopRow | null>(null)
const canTopExport = computed(() => top500Accumulated.value.length > 0)
const canTopRow = computed(() => top500Active.value !== null)

function onTop500Export(): void {
  if (canTopExport.value) void exportTop500()
}
/** Rule Log 下载（2026-12-28 用户定稿：按钮直接下载、不打开查看弹窗，RuleLogDialog 复刻件随之撤除）——
 *  rule_info/detail 游标拉尽全部行拼 .log 文本落地；Full Log 走接口 11 后端 zip，两者数据源不同 */
const ruleLogDownloading = ref(false)
async function ruleLogFromActive(): Promise<void> {
  const row = top500Active.value
  if (!row || ruleLogDownloading.value) return
  ruleLogDownloading.value = true
  try {
    const lines: string[] = []
    let cursor = ''
    do {
      const batch = await fetchRuleInfoDetail(row.blockId, row.startTime, cursor)
      lines.push(...batch.rawLogs)
      cursor = batch.cursor
    } while (cursor)
    downloadBlob(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }), `${row.ruleName}.log`)
  } catch (e) {
    errText.value = (e as Error)?.message || t('perfReport.serverRule.loadFailed')
  } finally {
    ruleLogDownloading.value = false
  }
}
function fullLogFromActive(): void {
  if (top500Active.value) void fullLog(top500Active.value)
}

/* ===== Export（上/下表共用；无视勾选全展开 Locked/Called，doc §4.6） ===== */
interface ExportDynCol {
  header: string
  kind: 'LOCK' | 'CALL'
  group: string
}
function exportColumns(): ExportDynCol[] {
  const cols: ExportDynCol[] = lockItems.value.map((g): ExportDynCol => ({ header: `Locked ${g}`, kind: 'LOCK', group: g }))
  cols.push(...callItems.value.map((g): ExportDynCol => ({ header: `Called ${g}`, kind: 'CALL', group: g })))
  return cols
}
async function exportUpper(): Promise<void> {
  const dyn = exportColumns()
  await exportRowsToExcel({
    sheetName: 'server_rule',
    columns: [
      { header: 'Server Category', value: (r: PerRow) => r.serverCategory },
      { header: 'Rule Name', value: (r: PerRow) => r.ruleName },
      { header: 'Inline', value: (r: PerRow) => (r.inline ? 'true' : 'false') },
      { header: 'Check Point', value: (r: PerRow) => `${Math.round(Math.min(1, Math.max(0, r.checkpoint)) * 100)}%` },
      { header: 'Count', value: (r: PerRow) => r.count },
      { header: 'Success CNT', value: (r: PerRow) => r.successCount },
      { header: 'Failed CNT', value: (r: PerRow) => r.failedCount },
      { header: 'Max', value: (r: PerRow) => r.max },
      { header: 'P98', value: (r: PerRow) => r.p98 },
      { header: 'P95', value: (r: PerRow) => r.p95 },
      { header: 'P90', value: (r: PerRow) => r.p90 },
      { header: 'Min', value: (r: PerRow) => r.min },
      { header: 'Total', value: (r: PerRow) => r.total },
      { header: 'Average', value: (r: PerRow) => r.average },
      { header: 'STDEV', value: (r: PerRow) => r.stdev },
      { header: 'Total Locked', value: (r: PerRow) => r.totalLocked },
      { header: 'Total Called', value: (r: PerRow) => r.totalCalled },
      ...dyn.map((d) => ({
        header: d.header,
        value: (r: PerRow) => r.costBreakDown?.find((c) => c.item === d.kind && c.group === d.group)?.summary ?? 0,
      })),
    ],
    rows: accumulated.value,
    fileName: t('perfReport.serverRule.exportUpperName'),
  })
}
async function exportTop500(): Promise<void> {
  const dyn = exportColumns()
  await exportRowsToExcel({
    sheetName: 'top_500',
    columns: [
      { header: 'Start Time', value: (r: TopRow) => r.startTime },
      { header: 'End Time', value: (r: TopRow) => r.endTime },
      { header: 'Server ID', value: (r: TopRow) => r.serverId },
      { header: 'Rule Name', value: (r: TopRow) => r.ruleName },
      { header: 'Cost Time', value: (r: TopRow) => r.costTime },
      { header: 'MES Cost Time', value: (r: TopRow) => r.mesCostTime },
      { header: 'Total Locked', value: (r: TopRow) => r.totalLocked },
      { header: 'Total Called', value: (r: TopRow) => r.totalCalled },
      { header: 'Hang Info', value: (r: TopRow) => r.hangCount },
      { header: 'Rule Result', value: (r: TopRow) => r.ruleResult },
      { header: 'Host IP', value: (r: TopRow) => r.hostIp },
      { header: 'TID', value: (r: TopRow) => r.tid },
      ...dyn.map((d) => ({
        header: d.header,
        value: (r: TopRow) => r.costBreakDown?.find((c) => c.item === d.kind && c.group === d.group)?.summary ?? 0,
      })),
    ],
    rows: top500Accumulated.value,
    fileName: t('perfReport.serverRule.exportTopName'),
  })
}

const fmt = (v: number | undefined): string => (v == null ? '' : (Math.round(v * 1000) / 1000).toString())

/** Top 500 表格与模块1 结果表对齐件（2026-12-28 用户定稿）：
 *  TID 列缩写阈值 20 字（模块1 ResultTable 同值推导，导出仍取完整值） */
const TID_MAX_CHARS = 20
/** wire14（yyyyMMddHHmmss）→ 'YYYY-MM-DD HH:mm:ss' 展示——模块1 的块时间入站即此格式；行上的原值
 *  仍传 hang_list / Full Log 接口（wire 契约不动，只改展示） */
function fmtWire14(v: string): string {
  return v.length === 14
    ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)} ${v.slice(8, 10)}:${v.slice(10, 12)}:${v.slice(12, 14)}`
    : v
}
</script>

<template>
  <div class="vui-fill psr-page">
    <!-- 搜索卡：5 条件 + Search（doc §二） -->
    <FvCard border class="psr-search">
      <v-form class="psr-search__form" @submit.prevent="search">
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
        <FvTextSelect
          v-model="env"
          :items="envItems"
          :label="t('perfReport.common.environment')"
          :error-messages="envIssues"
          required
        />
        <FvTextSelect v-model="cat" :items="catItems" :label="t('perfReport.common.serverCategory')" />
        <FvTextSelect v-model="ruleResult" :items="ruleResultItems" :label="t('perfReport.common.ruleResult')" />
        <FvSearchButton :disabled="!canSearch || loading" :loading="loading" />
      </v-form>
    </FvCard>

    <FvAlertStrip v-if="errText" kind="error" :text="errText" class="psr-error" />

    <!-- 结果区（2026-12-28 走查批）：搜索卡以下唯一纵向滚动区——Top 500 卡开启向下延展、不压缩上表；
         未进行任何查询时整区=空态卡居中「暂无数据」（doc 02 结果卡同口径） -->
    <div ref="belowEl" class="psr-below">
      <template v-if="searchedOnce">
        <!-- Rule Report 卡（§三）：上三图 + 上表 + 表下 动态耗时列/Export/Top 500 开关 -->
        <FvCard border class="psr-report">
          <div class="psr-charts">
            <ChartPanel
              :key="`dist-${searchEpoch}`"
              class="psr-charts__item"
              :title="chartTitle"
              :subtitle="t('perfReport.serverRule.allRulesCost')"
              file-name="all-rules-cost"
              :height="260"
              :option="distOption"
            />
            <template v-if="selectedRow">
              <ChartPanel
                :key="`mid-${selectedRow._key}-${searchEpoch}`"
                class="psr-charts__item"
                :title="chartTitle"
                :subtitle="selectedRow.ruleName"
                file-name="rule-cost-breakdown"
                :height="260"
                :option="midOption"
              />
              <ChartPanel
                :key="`rate-${selectedRow._key}-${searchEpoch}`"
                class="psr-charts__item"
                :title="chartTitle"
                :subtitle="selectedRow.ruleName"
                file-name="rule-cal-rate"
                :height="260"
                :loading="calRateLoading"
                :option="rightOption"
              />
            </template>
          </div>

          <div class="psr-table">
            <FvTable
              :data="tableRows"
              v-model:selected="selectedRow"
              :loading="loading"
              :page-content="tablePageContent"
              infinite
              select-mode="single"
              row-key="_key"
            :page-index="tablePageIndex"
            @update:page-index="onPageIndexChange"
            end-hint
          >
              <FvTableHeader :title="t('perfReport.serverRule.col.serverCategory')" data-key="serverCategory" />
              <FvTableHeader :title="t('perfReport.serverRule.col.ruleName')" data-key="ruleName" header-type="custom">
                <template #default="{ item }">
                  <span class="vui-mono">{{ (item as PerRow).ruleName }}</span>
                </template>
              </FvTableHeader>
              <FvTableHeader :title="t('perfReport.serverRule.col.inline')" data-key="inline" header-type="custom">
                <template #default="{ item }">
                  <!-- 全大写（2026-12-28 用户定稿）；导出仍小写 true/false 不动 -->
                  {{ (item as PerRow).inline ? 'TRUE' : 'FALSE' }}
                </template>
              </FvTableHeader>
              <FvTableHeader :title="t('perfReport.serverRule.col.checkpoint')" data-key="checkpoint" header-type="custom" align="end">
                <template #default="{ item }">
                  {{ Math.round(Math.min(1, Math.max(0, (item as PerRow).checkpoint)) * 100) }}%
                </template>
              </FvTableHeader>
              <FvTableHeader :title="t('perfReport.serverRule.col.count')" data-key="count" align="end" />
              <FvTableHeader :title="t('perfReport.serverRule.col.successCount')" data-key="successCount" align="end" />
              <FvTableHeader :title="t('perfReport.serverRule.col.failedCount')" data-key="failedCount" align="end" />
              <FvTableHeader v-for="d in dynCols" :key="d.key" :title="d.title" :data-key="d.key" header-type="custom" align="end">
                <template #default="{ item }">
                  {{ fmt((item as PerRow & Record<string, number>)[d.key]) }}
                </template>
              </FvTableHeader>
              <!-- 8 个耗时列（秒）：统一 fmt 3 位小数——真实后端 average/stdev 为完整浮点（2026-12-23 联调），
                   mock 两位小数时期未暴露；与动态耗时列同口径 -->
              <FvTableHeader
                v-for="k in COST_COLS"
                :key="k"
                :title="t(`perfReport.serverRule.col.${k}`)"
                :data-key="k"
                header-type="custom"
                align="end"
              >
                <template #default="{ item }">
                  {{ fmt((item as PerRow & Record<string, number>)[k]) }}
                </template>
              </FvTableHeader>
              <FvTableHeader :title="t('perfReport.serverRule.col.totalLocked')" data-key="totalLocked" align="end" />
              <FvTableHeader :title="t('perfReport.serverRule.col.totalCalled')" data-key="totalCalled" align="end" />
            </FvTable>
            <!-- 表格与按钮行的横线视觉隔离（模块1 结果卡同款，2026-12-28 用户定稿） -->
            <v-divider />
            <div class="psr-table__foot">
              <FvNormalButton :disabled="accumulated.length === 0" @click="exportUpper">
                {{ t('perfReport.serverRule.export') }}
              </FvNormalButton>
              <!-- Top 500 开关移至左侧、Export 之后（2026-12-28 用户定稿）；可选列钮=模块1 结果卡同款
                   （FvNormalButton outlined 文字钮、按钮行最右，2026-12-28 用户定稿） -->
              <FvSwitch v-model="top500Enabled" :label="t('perfReport.serverRule.top500')" />
              <FvNormalButton variant="outlined" class="psr-table__cols" :disabled="loading" @click="drawerOpen = true">
                {{ t('common.optionalColumns') }}
              </FvNormalButton>
            </div>
          </div>
        </FvCard>

        <!-- Top 500 卡（§五）：开关开时挂在 Rule Report 卡正下方、向下延展（定高内滚，不占上表空间） -->
        <FvCard v-if="top500Enabled" ref="topCard" border class="psr-top">
          <div class="psr-top__bar">
            <FvTextInput
              v-model="top500RuleName"
              :label="t('perfReport.common.ruleName')"
              :placeholder="t('perfReport.serverRule.top500Exact')"
            />
            <FvNormalButton :disabled="!searchedOnce || top500Loading" @click="refetchTop500">
              {{ t('perfReport.serverRule.refetch') }}
            </FvNormalButton>
          </div>
          <FvTable
            :data="top500Rows"
            v-model:selected="top500Active"
            :loading="top500Loading"
            :page-content="top500PageContent"
            infinite
            select-mode="single"
            row-key="_key"
            :page-index="top500PageIndex"
            @update:page-index="onTop500Page"
            end-hint
          >
            <!-- 时间格式对齐模块1（'YYYY-MM-DD HH:mm:ss'，2026-12-28 用户定稿）：wire14 只转展示、
                 行原值仍作 hang_list / Full Log 入参 -->
            <FvTableHeader :title="t('perfReport.serverRule.col.startTime')" data-key="startTime" header-type="custom">
              <template #default="{ item }">
                <span class="vui-mono text-no-wrap">{{ fmtWire14((item as TopRow).startTime) }}</span>
              </template>
            </FvTableHeader>
            <FvTableHeader :title="t('perfReport.serverRule.col.endTime')" data-key="endTime" header-type="custom">
              <template #default="{ item }">
                <span class="vui-mono text-no-wrap">{{ fmtWire14((item as TopRow).endTime) }}</span>
              </template>
            </FvTableHeader>
            <FvTableHeader :title="t('perfReport.serverRule.col.serverId')" data-key="serverId" header-type="custom">
              <template #default="{ item }">
                <span class="vui-mono">{{ (item as TopRow).serverId }}</span>
              </template>
            </FvTableHeader>
            <FvTableHeader :title="t('perfReport.serverRule.col.ruleName')" data-key="ruleName" header-type="custom">
              <template #default="{ item }">
                <span class="vui-mono">{{ (item as TopRow).ruleName }}</span>
              </template>
            </FvTableHeader>
            <FvTableHeader :title="t('perfReport.serverRule.col.costTime')" data-key="costTime" header-type="custom" align="end" sort>
              <template #default="{ item }">
                {{ fmt((item as TopRow).costTime) }}
              </template>
            </FvTableHeader>
            <FvTableHeader v-for="d in dynCols" :key="d.key" :title="d.title" :data-key="d.key" header-type="custom" align="end" sort>
              <template #default="{ item }">
                {{ fmt((item as TopRow & Record<string, number>)[d.key]) }}
              </template>
            </FvTableHeader>
            <FvTableHeader :title="t('perfReport.serverRule.col.mesCostTime')" data-key="mesCostTime" header-type="custom" align="end">
              <template #default="{ item }">
                {{ fmt((item as TopRow).mesCostTime) }}
              </template>
            </FvTableHeader>
            <FvTableHeader :title="t('perfReport.serverRule.col.totalLocked')" data-key="totalLocked" align="end" />
            <FvTableHeader :title="t('perfReport.serverRule.col.totalCalled')" data-key="totalCalled" align="end" />
            <FvTableHeader :title="t('perfReport.serverRule.col.ruleResult')" data-key="ruleResult" />
            <FvTableHeader :title="t('perfReport.serverRule.col.hostIp')" data-key="hostIp" header-type="custom">
              <template #default="{ item }">
                <span class="vui-mono">{{ (item as TopRow).hostIp }}</span>
              </template>
            </FvTableHeader>
            <!-- TID：超 20 字缩写 + 每格复制钮（shared FvEllipsisCopy，模块1 结果表 TID 列同形态，
                 2026-12-28 用户定稿） -->
            <FvTableHeader :title="t('perfReport.serverRule.col.tid')" data-key="tid" header-type="custom">
              <template #default="{ item }">
                <FvEllipsisCopy
                  class="vui-mono"
                  :text="(item as TopRow).tid"
                  :max-chars="TID_MAX_CHARS"
                  :copy-label="t('perfReport.serverRule.tid.copy')"
                />
              </template>
            </FvTableHeader>
            <!-- Hang Info 末列恒最后（2026-12-28 用户定稿，模块1 Server Hang 末列同口径——原位夹在
                 Total Called / Rule Result 间、动态列开启后被横向滚动埋住）。格样式 2026-12-28 对齐模块1：
                 FvNormalButton 小号 tonal error 恒渲染（hangCount≤0 禁用），文本=挂起 (N)——原「数字格原生
                 button」定稿就此作废（AGENTS 原生 button 清单已同步摘除该处） -->
            <FvTableHeader :title="t('perfReport.serverRule.col.hangInfo')" data-key="hangCount" header-type="custom" align="end" sort>
              <template #default="{ item }">
                <!-- .stop：行点击=选中该行（模块1 Server Hang 列同口径），按钮点击不冒泡 -->
                <FvNormalButton
                  size="small"
                  variant="tonal"
                  color="error"
                  :disabled="!((item as TopRow).hangCount > 0)"
                  @click.stop="openHang(item as TopRow)"
                >
                  {{ t('perfReport.serverRule.col.hangShort') }} ({{ (item as TopRow).hangCount }})
                </FvNormalButton>
              </template>
            </FvTableHeader>
          </FvTable>

          <!-- 表下按钮行（2026-12-28 用户定稿，模块1 结果卡同款）：Export 软禁用（有行即可用）｜
               Rule Log / Full Log 跟随选中行（行点击高亮、未选禁用）+ 各自下载权限（无权限禁用） -->
          <v-divider />
          <div class="psr-top__actions">
            <FvNormalButton
              variant="outlined"
              class="psr-top__export"
              :class="{ 'psr-top__export--inactive': !canTopExport }"
              :aria-disabled="!canTopExport || undefined"
              :ripple="canTopExport"
              @click="onTop500Export"
            >
              {{ t('perfReport.serverRule.exportRow') }}
            </FvNormalButton>
            <v-divider vertical class="mx-2 my-1" />
            <FvPrimaryButton :disabled="!canTopRow || !canRuleLog" :loading="ruleLogDownloading" @click="ruleLogFromActive">
              {{ t('perfReport.serverRule.ruleLogBtn') }}
            </FvPrimaryButton>
            <FvPrimaryButton :disabled="!canTopRow || !canFullLog" @click="fullLogFromActive">
              {{ t('perfReport.serverRule.fullLogBtn') }}
            </FvPrimaryButton>
          </div>
        </FvCard>
      </template>

      <!-- 空态卡（2026-12-28 用户定稿，doc 02 结果卡同口径）：未进行任何查询即铺满结果区、居中「暂无数据」 -->
      <FvCard v-else border class="psr-empty">
        <span>{{ t('perfReport.common.noData') }}</span>
      </FvCard>
    </div>

    <ColumnSettingsDrawer
      v-model="drawerOpen"
      :settings="columnSettings"
      :lock-items="lockItems"
      :call-items="callItems"
      @apply="applyCols"
    />
  </div>
</template>

<style scoped>
.psr-page {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-height: 0;
}
.psr-search {
  flex: 0 0 auto;
}
/* 搜索卡栅格（2026-12-28 用户定稿）：5 条件五等分占满五列、查询钮以 auto 轨紧跟 Rule Result 且
   底缘对齐；窄于 1280 降三列（钮换行到次行仍紧跟 Rule Result）。列距 8px：1280 pane 下等分列宽
   容得下 FvTimer 内容宽 189px（盒只伸不缩，见 fvtimer-layout-gotchas）。 */
.psr-search__form {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr)) auto;
  align-items: end;
  gap: 12px 8px;
  padding: 12px;
}
.psr-search__form > .v-btn {
  justify-self: start;
}
@media (max-width: 1279px) {
  .psr-search__form {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
/* 清零 tokens 字段外边距（TXN 负载页 2026-12-24 定式）：栅格列宽整个让给控件盒，间距归 grid gap */
.psr-search__form > .fv-timer,
.psr-search__form > .fv-text-select {
  margin: 0;
}
.psr-error {
  flex: 0 0 auto;
}
/* 结果区：搜索卡以下唯一纵向滚动区（2026-12-28 用户定稿）——Top 500 卡向下延展、超出即滚动 */
.psr-below {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
}
.psr-report {
  /* 定高=结果区高减 3px 缝（与 Top 500 卡的间距）：开启 Top 500 时本卡高度不变、不出压缩 */
  flex: none;
  height: calc(100% - 3px);
  min-height: 320px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.psr-charts {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 3px;
  /* 左右内距 5px=表格外边距：三图外缘与表格左右缘对齐（2026-12-28 用户定稿） */
  padding: 3px 5px;
}
.psr-charts__item {
  border: 1px solid var(--vui-border);
  border-radius: var(--vui-radius-s);
  min-width: 0;
}
.psr-table {
  flex: 1 1 auto;
  min-height: 240px;
  display: flex;
  flex-direction: column;
}
/* 表格四边各留 5px（模块1 结果表 .vui-result-table 2026-12-24 定式，2026-12-28 两表对齐） */
.psr-table > :first-child {
  flex: 1 1 auto;
  min-height: 0;
  margin: 5px;
}
.psr-table__foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 12px 10px;
}
.psr-table__cols {
  margin-left: auto;
}
/* Top 500 卡：与结果卡同高（2026-12-28 用户定稿：同占结果区一整屏，开启即滚到卡顶）、表内滚
   （infinite 加载依赖内滚容器） */
.psr-top {
  flex: 0 0 auto;
  height: calc(100% - 3px);
  min-height: 320px;
  margin-top: 3px;
  display: flex;
  flex-direction: column;
}
.psr-top > .fv-table {
  flex: 1 1 auto;
  min-height: 0;
  margin: 5px;
}
/* Top 500 表下按钮行：次钮组｜主钮组（模块1 结果卡同款 ga-3/pa-3 档） */
.psr-top__actions {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
}
/* Export 软禁用：外观颜色不变，仅鼠标悬停呈禁用光标（模块1 .vui-export-btn--inactive 同款） */
.psr-top__export--inactive {
  cursor: not-allowed;
}
/* 空态卡（未查询时，doc 02 结果卡同口径）：铺满结果区、居中「暂无数据」 */
.psr-empty {
  flex: 1 1 auto;
  min-height: 320px;
  display: grid;
  place-items: center;
  color: var(--vui-text-secondary);
  font-size: 13px;
}
/* Top 500 卡顶栏（2026-12-28 用户定稿，搜索卡同配方）：五等分栅格——Rule 名称占一格、
   Refetch 钮 justify-self:start 紧跟其后（次格左缘）、底缘对齐（tokens 字段下外距 7px 清零，
   否则钮底缘比输入框可见底缘低 7px）；左内距 5px=表格外边距，Rule 名称框与表格左缘对齐 */
.psr-top__bar {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  align-items: end;
  gap: 12px 8px;
  padding: 10px 12px 10px 5px;
}
.psr-top__bar > .v-btn {
  justify-self: start;
}
.psr-top__bar > .fv-text-input {
  margin: 0;
}
</style>
