<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import FvInteractiveDialog from '@/shared/dialog/FvInteractiveDialog.vue'
import FvTextInput from '@/shared/components/FvTextInput.vue'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvPrimaryButton from '@/shared/components/FvPrimaryButton.vue'
import { showOpError } from '@/shared/api/opError'
import { resolveLogMonitorAlarm } from '@/api/telemetry-hub/requests/logMonitorAlarmRequest'
import { resolveSrvHangMonitorAlarm } from '@/api/telemetry-hub/requests/srvHangMonitorAlarmRequest'

import type { LogMonitorAlarmDetailDto } from '@/api/telemetry-hub/types/logMonitorAlarmTypes'
import type { ServerHangMonitorDetailDto } from '@/api/telemetry-hub/types/srvHangMonitorAlarmTypes'

/**
 * 解决告警弹窗（模块2 · 05 §2.4 / 06 §2.4，2026-12-24；经 openInteractiveDialog 打开，两页共用）：
 * 录入必填的 Resolved Comment（≤512，库表列宽口径——服务端只守必填、长度归前端约束）后提交。
 * 单条（行内 Resolved 开关）与批量（Resolve 钮）同一弹窗、同一接口——issueIds 恒数组形态、只含未解决行。
 * 提交收口本组件（ChangeUserStateDialog 同模式）：成功 → emit('resolve', 实际被更新的行) + 关窗；
 * 失败 → showOpError（如 LogMonitorIssueNotFound = 已被他人解决），弹窗保留可改可重试；
 * 取消 / Esc → 无载荷，页面据此回拨开关。
 */
const props = defineProps<{
  /** 待解决的 issueId（只含未解决行） */
  issueIds: string[]
  /** 两域解决接口不同：log_monitor / srv_hang_monitor */
  domain: 'logMonitor' | 'srvHangMonitor'
}>()

const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{
  resolve: [rows: LogMonitorAlarmDetailDto[] | ServerHangMonitorDetailDto[]]
}>()

const { t } = useI18n()
const formRef = ref()
const saving = ref(false)
const form = reactive({ comment: '' })

const requiredRule = (v: unknown) => !!String(v ?? '').trim() || t('monitorAlarm.alarmView.resolvedCommentRequired')

async function submit() {
  const { valid } = await formRef.value.validate()
  if (!valid || saving.value) return
  const ro = { issueIds: props.issueIds, resolvedComment: form.comment.trim() }
  saving.value = true
  try {
    const rows =
      props.domain === 'logMonitor' ? await resolveLogMonitorAlarm(ro) : await resolveSrvHangMonitorAlarm(ro)
    emit('resolve', rows)
    open.value = false
  } catch (e) {
    showOpError(e)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <FvInteractiveDialog v-model="open" :title="t('monitorAlarm.alarmView.resolveTitle')" center-title>
    <v-form ref="formRef" class="vui-form-col pt-1" @submit.prevent="submit">
      <FvTextInput
        v-model="form.comment"
        type="comment"
        :label="t('monitorAlarm.alarmView.resolvedComment')"
        :rules="[requiredRule]"
        required
        maxlength="512"
      />
    </v-form>
    <template #actions>
      <FvNormalButton @click="open = false">{{ t('common.cancel') }}</FvNormalButton>
      <FvPrimaryButton class="alarm-resolve__ok" :loading="saving" @click="submit">
        {{ t('common.confirm') }}
      </FvPrimaryButton>
    </template>
  </FvInteractiveDialog>
</template>

<style scoped>
/* 确认钮右缘与备注框边框对齐（2026-12-27 用户定稿）：字段左右外距归零后，框缘=body 16px 内容缘；
   基座按钮行右缘距 12px（actions 容器在 FvBaseDialog 模板内、scoped :deep 打不到 teleport 后的它），
   改由确认钮自身补 4px 右外距 → 钮缘与框缘同线 */
:deep(.fv-text-input) {
  margin-inline: 0;
}

.alarm-resolve__ok {
  margin-right: 4px;
}
</style>
