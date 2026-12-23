import { invoke } from '@tauri-apps/api/core'
import { reviewCandy, type CandyScores } from './candy'

export type Page = 'home' | 'fp' | 'candy' | 'art' | 'history' | 'sites' | 'bank' | 'settings'
export type Kind = 'fp' | 'candy' | 'art'
export type Mode = 'manual' | 'api'
export type Api = 'responses' | 'chat_completions' | 'messages' | 'gemini'
export const apis: Record<Api, string> = {
  responses: 'OpenAI Responses',
  chat_completions: 'OpenAI Chat Completions',
  messages: 'Anthropic Messages',
  gemini: 'Google Gemini',
}
export const titles: Record<Page, string> = {
  home: '工作台',
  fp: '模型指纹',
  candy: '糖果推理',
  art: '鹈鹕实验室',
  history: '检测历史',
  sites: '连接管理',
  bank: '参考库',
  settings: '设置',
}
export const kindNames: Record<Kind, string> = { fp: '数字指纹', candy: '糖果题', art: '鹈鹕动画' }
export const builtinIds = ['coast', 'harbor', 'sunset']
export type Theme = 'light' | 'dark' | 'system'
export interface Settings {
  theme: Theme
  automatic: 'off' | 'check' | 'install'
  mirror: boolean
  history: boolean
}
export type Version = { id: string; built_at: string; count: number; builtin: boolean }
export type Reference = {
  id: string
  display_name: string
  family: string
  family_name: string
  response_count: number
}
export type Catalog = {
  current: Version
  models: Reference[]
  versions: Version[]
  warning: string | null
}
export type Target = { model: string; effort: string }
export type Site = {
  id: string
  name: string
  base_url: string
  api: Api
  stream: boolean
  limit: number | null
  models: Target[]
  remember: boolean
  ready: boolean
}
export type Endpoint = Target & { id: string; index: number; site: Site }
export type Challenge = { prompt: string; id: string; expected_count: number }
export type Sample = {
  prompt: string
  text: string
  expected_count?: number
  error?: string
  elapsed?: number
  model?: string
  input_tokens?: number
  output_tokens?: number
  first_ms?: number
}
export type Candidate = {
  model: string
  display_name: string
  family_name: string
  score: number
  probability: number | null
}
export type Scored = {
  version: Version
  parsed: number[][]
  analysis: {
    decision: 'scored' | 'not_model' | 'partial' | 'unscorable'
    prediction: string
    prediction_name: string
    family_prediction_name: string
    results: Candidate[]
    probability: number | null
    used_outputs: number
    diagnostics: { parsed_numbers: number; accepted: boolean; minimum_numbers: number }[]
    model_version: { base_sha256: string }
  }
}
export type Row = {
  id: string
  at: number
  origin: Mode
  kind: Kind
  station: string
  model: string
  effort: string
  summary: string
  elapsed: number
  attempts: number
  failed: number
  hits?: number | null
  candy?: CandyScores
  confidence?: number | null
  version?: string | null
}
export type Detail = {
  samples: Sample[]
  score?: Scored
  strict?: boolean
  svg?: string
  topic?: string
  note?: string
  request?: { api: Api; stream: boolean; limit: number | null }
}
export type Entry = { meta: Row; detail: Detail }
export type Art = { id: string; name: string; label: string; svg: string }
export type Toast = (msg: string, warning?: boolean) => void

export const rpc = <T>(cmd: string, payload?: Record<string, unknown>) => invoke<T>(cmd, payload)
export const detailOf = (id: string) => rpc<Detail>('detail', { id })
export const id = () => crypto.randomUUID()
export function toEndpoints(sites: Site[]): Endpoint[] {
  return sites.flatMap((site) =>
    site.models.map((m, index) => ({ ...m, index, site, id: site.id + '-' + index })),
  )
}
export function buildRow(
  kind: Kind,
  samples: Sample[],
  source: Endpoint | string,
  summary: string,
  extra: Partial<Row> = {},
): Row {
  const manual = typeof source === 'string'
  return {
    id: id(),
    at: Date.now(),
    kind,
    origin: manual ? 'manual' : 'api',
    station: manual ? '手动导入' : source.site.name,
    model: manual ? source.trim() || '未标注模型' : source.model,
    effort: manual ? '' : source.effort,
    summary,
    elapsed: samples.reduce((a, x) => a + (x.elapsed || 0), 0),
    attempts: samples.length,
    failed: samples.filter((s) => s.error).length,
    ...extra,
  }
}
export function requestOf(source: Endpoint | string) {
  if (typeof source === 'string') return undefined
  const { api, stream, limit } = source.site
  return { api, stream, limit }
}
export function percent(n?: number | null) {
  if (n == null) return '—'
  if (n > 0 && n < 0.001) return '<0.1%'
  if (n > 0.999 && n < 1) return '>99.9%'
  return (n * 100).toFixed(1) + '%'
}
export function duration(n?: number) {
  return !n ? '—' : n < 1000 ? n + ' ms' : (n / 1000).toFixed(1) + ' s'
}
export function when(ms: number) {
  return new Date(ms).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
export function stamp(time: string) {
  return time.slice(0, 10)
}
export function fileSafe(s: string) {
  return s.replace(/[\\/:*?"<>|]/g, '-').slice(0, 96)
}
export function grade(text: string) {
  return /(?:^|[^0-9])21(?:[^0-9]|$)/.test(text)
}
export function reason(score: Scored) {
  const a = score.analysis
  if (a.decision === 'not_model') return '数字序列特征异常'
  if (a.decision === 'unscorable') return '有效样本不足'
  return a.prediction_name
}
export function compareName(claimed: string, s: Scored) {
  if (!claimed.trim() || claimed === '未标注模型' || !s.analysis.results.length) return ''
  const norm = (m: string) => m.toLowerCase().replace(/[^a-z0-9]/g, '')
  const match = s.analysis.results.find((x) =>
    [x.model, x.display_name].some((n) => norm(n) === norm(claimed)),
  )
  if (!match) return '声明型号未精确匹配库内名称'
  return match.model === s.analysis.prediction ? '首选与声明型号一致' : '首选与声明型号不同'
}
export async function analyze(samples: Sample[], strict: boolean): Promise<Scored> {
  return rpc<Scored>('analyze', {
    inputs: samples.map((s) => ({ text: s.text, expected_count: s.expected_count })),
    strict,
  })
}
export function fingerprintEntry(
  samples: Sample[],
  source: Endpoint | string,
  score: Scored,
  strict: boolean,
): Entry {
  const meta = buildRow('fp', samples, source, reason(score), {
    confidence: score.analysis.probability,
    version: score.version.built_at,
  })
  return { meta, detail: { samples, score, strict, request: requestOf(source) } }
}
export function candyEntry(samples: Sample[], source: Endpoint | string): Entry {
  const candy = samples.map((s) => (s.error ? null : reviewCandy(s.text, grade(s.text))))
  const hits = candy.filter((s) => s?.hit).length
  const total = samples.filter((s) => !s.error).length
  const summary = !total
    ? '请求失败'
    : total === 1
      ? hits
        ? '命中 21'
        : '未命中 21'
      : hits + ' / ' + total + ' 命中'
  return {
    meta: buildRow('candy', samples, source, summary, { hits, candy }),
    detail: { samples, request: requestOf(source) },
  }
}
export function describe(err: unknown) {
  return err instanceof Error ? err.message : String(err)
}
export async function copyText(text: string, notify: Toast) {
  try {
    await navigator.clipboard.writeText(text)
    notify('已复制到剪贴板')
  } catch {
    const input = document.createElement('textarea')
    input.value = text
    input.style.position = 'fixed'
    input.style.opacity = '0'
    const parent = document.querySelector('dialog[open]') || document.body
    parent.appendChild(input)
    input.select()
    const ok = document.execCommand('copy')
    input.remove()
    notify(ok ? '已复制到剪贴板' : '剪贴板不可用，请选中文字手动复制', !ok)
  }
}
export async function save(name: string, text: string, notify: Toast) {
  try {
    if (
      await rpc<boolean>('save_text', {
        name: fileSafe(name.replace(/\.[^.]+$/, '')) + name.slice(name.lastIndexOf('.')),
        text,
      })
    )
      notify('已保存文件')
  } catch (e) {
    notify(describe(e), true)
  }
}
export function loadPref<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem('pl.' + key) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}
export function savePref(key: string, value: unknown) {
  localStorage.setItem('pl.' + key, JSON.stringify(value))
}
