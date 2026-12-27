<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import FvTextInput from '@/shared/components/FvTextInput.vue'
import FvTextSelect from '@/shared/components/FvTextSelect.vue'
import FvPrimaryButton from '@/shared/components/FvPrimaryButton.vue'
import { fetchMiscEnvList } from '@/api/telemetry-hub/requests/systemMiscRequest'
import { DEFAULT_PREVIOUS_DAYS } from '../utils/alarmWindow'

/**
 * 告警展示工具栏（模块件，2026-12-24；模块2 · 05 关键字告警展示 / 06 Server Hang 告警展示两页共用）：
 * Environment 下拉（可为空 = 不限环境；候选 Misc env/list，接口异常下拉空、不阻断页面）+
 * Previous Days 输入（1~60 正整数；**留空 = 按默认 30 天**，不是「不限」）+ Refresh 钮。
 * 点 Refresh（或表单内 Enter）经校验后抛 refresh，携带解析好的查询条件；输入过程不触发查询。
 * 2026-12-27 定稿（TXN 负载搜索卡同口径）：一行五等分，两条件占前两条轨、Refresh 紧跟过去天数后一轨；
 * 天数越界**实时红 Hint 落控件**并禁用 Refresh（取代原 rules+提交时 validate）；
 * 两条件均允许空值语义（环境空=不限 / 天数空=30）→ 不加红星、无必填校验。
 */
const { t } = useI18n()

const environment = defineModel<string>('environment', { default: '' })
const previousDays = defineModel<string>('previousDays', { default: '' })

const emit = defineEmits<{
  refresh: [input: { environment: string; previousDays: number }]
}>()

const envOptions = ref<string[]>([])

/** 留空放行；有值须为 1~60 的正整数——实时计算，红 Hint 与禁用共用同一事实源 */
const daysIssues = computed(() => {
  const s = previousDays.value.trim()
  if (!s) return []
  if (!/^\d+$/.test(s) || Number(s) < 1 || Number(s) > 60) {
    return [t('monitorAlarm.alarmView.previousDaysRange')]
  }
  return []
})

onMounted(async () => {
  try {
    envOptions.value = await fetchMiscEnvList()
  } catch {
    // 候选拉取失败：下拉空、不阻断页面其他部分（文档口径）
  }
})

function onRefresh() {
  if (daysIssues.value.length) return
  const s = previousDays.value.trim()
  emit('refresh', {
    environment: environment.value.trim(),
    previousDays: s ? Number(s) : DEFAULT_PREVIOUS_DAYS,
  })
}
</script>

<template>
  <!-- 五等分一行（TXN 搜索卡定式）：环境第 1 轨、过去天数第 2 轨、Refresh 贴第 3 轨左缘紧跟其后；
       align-items:end 底缘平齐，字段外距归零（间距由 grid gap 单一承担） -->
  <v-form class="alarm-filter" @submit.prevent="onRefresh">
    <FvTextSelect
      v-model="environment"
      class="alarm-filter__env"
      :items="envOptions"
      :label="t('monitorAlarm.alarmView.environment')"
      :hint="t('monitorAlarm.alarmView.environmentHint')"
      show-hint
    />
    <FvTextInput
      v-model="previousDays"
      class="alarm-filter__days"
      :label="t('monitorAlarm.alarmView.previousDays')"
      :hint="t('monitorAlarm.alarmView.previousDaysHint')"
      show-hint
      :error-messages="daysIssues"
      inputmode="numeric"
      maxlength="2"
      clear
    />
    <!-- 违反检查规则即禁用（原因由控件红提示说明，2026-12-27 用户定稿）；
         图标 size=15 对齐 FvSearchButton 查询钮基准（同日定稿） -->
    <FvPrimaryButton type="submit" :disabled="daysIssues.length > 0">
      <template #prepend>
        <v-icon icon="fas fa-rotate-right" size="15" />
      </template>
      {{ t('common.refresh') }}
    </FvPrimaryButton>
  </v-form>
</template>

<style scoped>
.alarm-filter {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  align-items: end;
  gap: 12px 8px;
  /* 左右 5px：与两页卡内表格的 5px 外边距同缘（2026-12-27 用户定稿） */
  padding: 12px 5px 0;
}

/* Refresh 不拉满轨宽，贴第 3 轨左缘（TXN 搜索卡同口径） */
.alarm-filter > .v-btn {
  justify-self: start;
}

/* 全局字段规范 margin 3/3/7 在栅格轨里吃掉列宽、并把控件抬起与钮底边错位——归零，间距由 gap 承担 */
.alarm-filter__env,
.alarm-filter__days {
  margin: 0;
}
</style>
