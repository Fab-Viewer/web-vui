<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import FvInteractiveDialog from '@/shared/dialog/FvInteractiveDialog.vue'
import FvTextInput from '@/shared/components/FvTextInput.vue'
import FvTimer from '@/shared/components/FvTimer.vue'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvTab from '@/shared/components/FvTab.vue'
import FvTable from '@/shared/components/FvTable.vue'
import FvTableHeader from '@/shared/components/FvTableHeader.vue'
import { parseMESRequestMessage } from '@/shared/utils/mesRequestMessageParser'

import type { FvTabItem } from '@/shared/components/FvTab.vue'

/**
 * 告警 More Info 弹框（模块2 · 05 §2.5 / 06 §2.5，2026-12-24；经 openInteractiveDialog 打开，两页共用）：
 * 纯展示、字段全禁用、数据取自当前行对象不调接口，**只有「关闭」一个按钮**（与「解决」弹框不是同一个）。
 * 2026-12-27 用户定稿 FvTab 双页签重排：
 * - 页签 1（在前）· 解决信息：两列栅格——解决人 / 解决时间各占一列，解决备注跨两列在第二行；
 * - 页签 2（在后）· 请求参数：表格上方先显示完整请求参数字符串（原「Rule Message」Label 块，用户追加定稿），
 *   下接解析表——组织参考功能 2 对比弹窗的参数解析：parseMESRequestMessage 解析块首行，
 *   FvTable 两列（参数名 / 参数值）；解析失败显示错误文案。
 * - 06 Server Hang 告警不传 ruleMessage → 无参数可展示，不出页签条、只渲染解决信息（同单区块）。
 */
const props = defineProps<{
  resolvedTime: string
  resolvedUser: string
  resolvedComment: string
  /** 块首行原文；传入（含空串）即出「请求参数」页签 */
  ruleMessage?: string
}>()

const open = defineModel<boolean>({ required: true })

const { t } = useI18n()

const hasParams = computed(() => props.ruleMessage !== undefined)
const tab = ref<'resolve' | 'params'>('resolve')
const tabItems = computed<FvTabItem[]>(() => {
  const items: FvTabItem[] = [{ title: t('monitorAlarm.alarmView.tabResolve'), value: 'resolve' }]
  if (hasParams.value) items.push({ title: t('monitorAlarm.alarmView.tabParams'), value: 'params' })
  return items
})

/** 参数行（页签 2 表格 data；key 唯一可作 row-key） */
const parsed = computed(() => (hasParams.value ? parseMESRequestMessage(props.ruleMessage ?? '') : null))
const paramRows = computed(() => (parsed.value?.ok ? parsed.value.kv : []))
</script>

<template>
  <FvInteractiveDialog
    v-model="open"
    :title="t('monitorAlarm.alarmView.moreInfoTitle')"
    :max-width="640"
    center-title
    :body-scroll="false"
  >
    <div class="alarm-info pt-1">
      <!-- 双页签才出 Tab 条（06 无参数=单区块，不挂只有一页的页签条） -->
      <FvTab v-if="hasParams" v-model="tab" :items="tabItems" class="alarm-info__tabs" />

      <!-- 页签 1 · 解决信息：人/时间两列，备注跨列第二行 -->
      <div v-show="!hasParams || tab === 'resolve'" class="alarm-info__grid">
        <FvTextInput :model-value="props.resolvedUser" disabled :label="t('monitorAlarm.alarmView.resolvedUser')" />
        <FvTimer :model-value="props.resolvedTime" mode="datetime" disabled :label="t('monitorAlarm.alarmView.resolvedTime')" />
        <FvTextInput
          class="alarm-info__comment"
          :model-value="props.resolvedComment"
          type="comment"
          disabled
          :label="t('monitorAlarm.alarmView.resolvedComment')"
        />
      </div>

      <!-- 页签 2 · 请求参数（对比弹窗参数解析同组织）：原文块 + 解析表（2026-12-27 用户追加：
           完整请求参数字符串回到表格上方，沿用原「Rule Message」Label 形态） -->
      <div v-if="hasParams" v-show="tab === 'params'" class="alarm-info__params">
        <div class="alarm-info__block">
          <span class="alarm-info__label">{{ t('monitorAlarm.alarmView.ruleMessageFull') }}</span>
          <!-- 全文纯展示：不截断、自动换行 -->
          <div class="alarm-info__text vui-mono">{{ props.ruleMessage }}</div>
        </div>
        <div v-if="parsed && !parsed.ok" class="alarm-info__parse-failed">
          {{ t('monitorAlarm.alarmView.parseFailed') }}
        </div>
        <FvTable v-else class="alarm-info__table" :data="paramRows" row-key="key">
          <FvTableHeader :title="t('monitorAlarm.alarmView.paramName')" data-key="key" header-type="custom">
            <template #default="{ item }">
              <span class="vui-mono">{{ (item as { key: string }).key }}</span>
            </template>
          </FvTableHeader>
          <FvTableHeader :title="t('monitorAlarm.alarmView.paramValue')" data-key="value" header-type="custom">
            <template #default="{ item }">
              <span class="vui-mono">{{ (item as { value: string }).value }}</span>
            </template>
          </FvTableHeader>
        </FvTable>
      </div>
    </div>
    <template #actions>
      <FvNormalButton @click="open = false">{{ t('common.close') }}</FvNormalButton>
    </template>
  </FvInteractiveDialog>
</template>

<style scoped>
/* 弹窗填充链（RuleCompareDialog 定式）：bodyScroll=false 后根层吃满正文，
   纵向滚动只发生在参数表格内部，Tab 条与原文块恒显（2026-12-27 用户定稿） */
.alarm-info {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.alarm-info__tabs {
  flex: none;
  margin-bottom: 12px;
}

/* 解决信息两列栅格：字段外距归零，节奏由 gap 单一承担（解决弹窗对齐同口径） */
.alarm-info__grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px 8px;
}

.alarm-info__grid > * {
  margin: 0;
}

.alarm-info__comment {
  grid-column: 1 / -1;
}

.alarm-info__params {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.alarm-info__block {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

/* 参数表满高链：滚动收在表格体内，弹窗 Body 不出滚动条 */
.alarm-info__table {
  flex: 1 1 auto;
  min-height: 0;
}

/* 区块小标题：与字段浮动 label 同档（13px / 18px / 次要色） */
.alarm-info__label {
  font-size: 13px;
  line-height: 18px;
  color: var(--vui-text-secondary);
}

/* Rule Message 全文（Label 形式）：整段可读、不自身滚动 */
.alarm-info__text {
  padding: 6px 8px;
  border-radius: var(--vui-radius-s);
  background: var(--vui-fill-alter);
  font-size: 12px;
  line-height: 18px;
  color: var(--vui-text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.alarm-info__parse-failed {
  padding: 32px 0;
  text-align: center;
  font-size: 14px;
  color: var(--vui-error);
}
</style>
