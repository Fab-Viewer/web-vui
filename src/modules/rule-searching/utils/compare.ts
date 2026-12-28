/**
 * 对比区比对纯函数（模块 1 · 功能 2，doc 02 §4.2，2026-12-16；下框比对口径 2026-12-28 用户定稿改版）：
 * - 上框（请求消息）：KV 形态按 Key 严格相等对齐（不按别名归一）、行序=Key 字典序；
 *   XML 形态只保留 XMLDATA、格式化每标签一行（开/闭各一行、结构行保留、值挂开标签行），
 *   按标签名对齐（同名标签合一行，重复出现取首值——样例 B 的 slotInfo 多重复组不展开）；
 *   单侧缺 = 留空且算差异；两侧值不等 = 差异标红。
 * - 下框（完整日志）：行号逐行对齐（原始行号，折行不算新行）、短侧留空行补齐；
 *   差异判定（2026-12-28 用户定稿）：正则判行首带「MM/DD/YY」形态日期的行，只比第 3 个
 *   冒号后的文本（时间戳+来源段两侧天然不同，整行比对必全红）；未命中日期前缀的行
 *   （续行/堆栈行等）不裁剪、整行参与比对。
 * 两侧形态一般一致（同为 KV 或同为 XML），不设混合形态对齐规则——形态不一致显失败态。
 */

import type { MESRequestKvEntry, MESRequestMessageParseResult } from '@/shared/utils/mesRequestMessageParser'

export interface CompareRow {
  /** 第一列：Key 名（KV 形态）或标签名（XML 形态，闭标签行='/name'） */
  label: string
  source: string
  target: string
  /** 差异行（值不等 / 单侧缺）——标红 */
  diff: boolean
}

/** KV 形态：按 Key 严格相等对齐 + 字典序行序；解析不出多少摆多少（含动态键条目） */
export function compareKv(source: MESRequestKvEntry[], target: MESRequestKvEntry[]): CompareRow[] {
  const sm = new Map(source.map((e) => [e.key, e.value]))
  const tm = new Map(target.map((e) => [e.key, e.value]))
  const keys = [...new Set([...sm.keys(), ...tm.keys()])].sort()
  return keys.map((key) => {
    const s = sm.get(key) ?? ''
    const tv = tm.get(key) ?? ''
    return { label: key, source: s, target: tv, diff: s !== tv }
  })
}

interface XmlRow {
  tag: string
  value: string
  /** 结构行（闭标签 / 无值开标签） */
  isStructure: boolean
}

/** XML 文本 → 标签行序列（开标签一行、闭标签一行；值挂开标签行；纯结构行值空） */
function flattenXml(xmlText: string): XmlRow[] | null {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml')
  if (doc.querySelector('parsererror')) return null // 兜底⑦：解析失败留空（显失败态）
  const rows: XmlRow[] = []
  const walk = (el: Element): void => {
    const hasChildEl = el.children.length > 0
    rows.push({ tag: el.tagName, value: hasChildEl ? '' : (el.textContent ?? '').trim(), isStructure: hasChildEl })
    for (const child of Array.from(el.children)) walk(child)
    rows.push({ tag: `/${el.tagName}`, value: '', isStructure: true })
  }
  const root = doc.documentElement
  if (root) walk(root)
  return rows
}

/** XML 形态：按标签名对齐（同名合一行、重复取首值）；单侧缺=差异行 */
export function compareXml(sourceText: string, targetText: string): CompareRow[] | null {
  const s = flattenXml(sourceText)
  const t = flattenXml(targetText)
  if (!s || !t) return null
  const sm = new Map<string, XmlRow>()
  for (const r of s) if (!sm.has(r.tag)) sm.set(r.tag, r)
  const tm = new Map<string, XmlRow>()
  for (const r of t) if (!tm.has(r.tag)) tm.set(r.tag, r)
  // 行序：保持 Source 侧出现序为主、Target 独有标签附尾（结构化文档按原序比对更可读）
  const order: string[] = []
  for (const r of s) if (!order.includes(r.tag)) order.push(r.tag)
  for (const r of t) if (!order.includes(r.tag)) order.push(r.tag)
  return order.map((tag) => {
    const sr = sm.get(tag)
    const tr = tm.get(tag)
    const sv = sr?.isStructure ? '' : (sr?.value ?? '')
    const tv = tr?.isStructure ? '' : (tr?.value ?? '')
    const missing = !sr || !tr
    return { label: tag, source: sv, target: tv, diff: missing || (!sr?.isStructure && sv !== tv) }
  })
}

export type TopBoxCompare =
  | { ok: true; form: 'kv' | 'xml'; rows: CompareRow[] }
  | { ok: false; reason: 'parse' | 'mixed' | 'xml' }

/** 上框比对入口：两侧各取首行解析结果；形态不一致 = mixed（doc 不设混合对齐） */
export function compareFirstLine(
  source: MESRequestMessageParseResult,
  target: MESRequestMessageParseResult,
): TopBoxCompare {
  if (!source.ok || !target.ok) return { ok: false, reason: 'parse' }
  if (source.form === 'xml' && target.form === 'xml') {
    const rows = compareXml(source.xmlText, target.xmlText)
    return rows ? { ok: true, form: 'xml', rows } : { ok: false, reason: 'xml' }
  }
  if (source.form !== 'xml' && target.form !== 'xml') {
    return { ok: true, form: 'kv', rows: compareKv(source.kv, target.kv) }
  }
  return { ok: false, reason: 'mixed' }
}

export interface LogDiffRow {
  /** 原始行号（1 起；折行不算新行） */
  no: number
  source: string | null
  target: string | null
  /** 同一行号两侧「第 3 个冒号后文本」不等或单侧缺（缺=diff；2026-12-28 用户定稿口径） */
  diff: boolean
}

/** 完整日志行的比对载荷（2026-12-28 用户定稿）：先用正则判行首是否带「MM/DD/YY」形态日期——
 *  命中（如 12/18/26 15:18:49.82 QUERYsrv.1:）才从第 3 个冒号后取文本（日期 2 个+来源 1 个），
 *  前缀两侧天然不同不参与比对；未命中（续行/堆栈行等）不裁剪、整行参与比对；
 *  命中但冒号不足 3 个的行整行兜底 */
const LOG_DATE_PREFIX_RE = /^\s*\d{2}\/\d{2}\/\d{2}(?!\d)/

export function logComparePayload(line: string): string {
  if (!LOG_DATE_PREFIX_RE.test(line)) return line
  let idx = -1
  for (let n = 0; n < 3; n++) idx = line.indexOf(':', idx + 1)
  return idx === -1 ? line : line.slice(idx + 1)
}

/** 下框比对：首行之外的原文逐行号对齐、短侧留空行补齐；差异只看比对载荷（第 3 个冒号后文本） */
export function compareLogs(sourceLines: string[], targetLines: string[]): LogDiffRow[] {
  const n = Math.max(sourceLines.length, targetLines.length)
  const rows: LogDiffRow[] = []
  for (let i = 0; i < n; i++) {
    const s = i < sourceLines.length ? (sourceLines[i] ?? '') : null
    const t2 = i < targetLines.length ? (targetLines[i] ?? '') : null
    rows.push({
      no: i + 1,
      source: s,
      target: t2,
      diff: s === null || t2 === null ? true : logComparePayload(s) !== logComparePayload(t2),
    })
  }
  return rows
}
