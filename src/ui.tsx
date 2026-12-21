import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Channel } from '@tauri-apps/api/core'
import {
  Copy as CopyIcon,
  Check,
  ChevronDown,
  Plug,
  ClipboardPaste,
  Play,
  Square,
  Plus,
  X,
  Cable,
  ChevronRight,
  LoaderCircle,
  Trash2,
} from 'lucide-react'
import {
  copyText,
  describe,
  id,
  rpc,
  toEndpoints,
  type Entry,
  type Row,
  type Catalog,
  type Settings,
  type Endpoint,
  type Site,
  type Page,
  type Mode,
  type Toast,
  type Kind,
  type Sample,
} from './data'

export type WindowState = {
  page: Page
  go: (page: Page, mode?: Mode) => void
  mode: Mode
  setMode: (mode: Mode) => void
  sites: Site[]
  edit: (site?: Site) => void
  refreshSites: () => Promise<void>
  preferred: string
  setPreferred: (s: string) => void
  catalog: Catalog
  setCatalog: (s: Catalog) => void
  settings: Settings
  change: (s: Partial<Settings>) => void
  records: Row[]
  record: (entry: Entry, always?: boolean) => Promise<void>
  refreshRecords: () => Promise<void>
  open: (row: Row) => void
  showArt: (ids: string[]) => void
  artRequest: string[] | null
  consumeArt: () => void
  toast: Toast
  running: string
  setRunning: (s: string) => void
}
export const AppContext = createContext<WindowState | null>(null)
export const useLab = () => useContext(AppContext)!
export function Modal({
  title,
  close,
  children,
  wide = false,
  large = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
  large?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={large ? 'large' : wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      aria-label={title}
    >
      <div className="dialogHead">
        <h2>{title}</h2>
        <button className="icon ghost" aria-label="关闭" onClick={close}>
          <X />
        </button>
      </div>
      <div className="dialogBody">{children}</div>
    </dialog>
  )
}
export function Confirm({
  title,
  body,
  yes,
  close,
  label = '删除',
}: {
  title: string
  body: string
  label?: string
  yes: () => void
  close: () => void
}) {
  return (
    <Modal title={title} close={close}>
      <p>{body}</p>
      <div className="actions">
        <button onClick={close}>取消</button>
        <button className="danger" onClick={yes}>
          <Trash2 />
          {label}
        </button>
      </div>
    </Modal>
  )
}
export function Copy({
  value,
  label = '复制提示词',
  primary = false,
  compact = false,
}: {
  value: string
  label?: string
  primary?: boolean
  compact?: boolean
}) {
  const { toast } = useLab()
  return (
    <button
      type="button"
      className={(primary ? 'primary ' : '') + (compact ? 'icon ghost' : '')}
      disabled={!value}
      onClick={() => void copyText(value, toast)}
      title={label}
      aria-label={label}
    >
      <CopyIcon />
      {compact ? null : label}
    </button>
  )
}
export function ModeSwitch({ disabled = false }: { disabled?: boolean }) {
  const { mode, setMode } = useLab()
  return (
    <div className="tabs">
      <button disabled={disabled} aria-pressed={mode === 'manual'} onClick={() => setMode('manual')}>
        <ClipboardPaste />
        手动检测
      </button>
      <button disabled={disabled} aria-pressed={mode === 'api'} onClick={() => setMode('api')}>
        <Plug />
        API 直连
      </button>
    </div>
  )
}
export function ModelInput({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  return (
    <label className="label">
      声明模型 <span className="subtle">选填</span>
      <input
        list="refModels"
        placeholder="例如 gpt-6.3-astra"
        value={value}
        maxLength={100}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}
export function ErrorText({ value }: { value: string }) {
  return value ? (
    <div className="error" role="alert">
      {value}
    </div>
  ) : null
}
export function Spinner() {
  return <LoaderCircle className="spin" />
}
export function Empty({ children, icon }: { children: ReactNode; icon: ReactNode }) {
  return (
    <div className="empty">
      {icon}
      <div>{children}</div>
    </div>
  )
}
export function Selection({
  choices,
  onSelect,
}: {
  choices: Endpoint[]
  onSelect: (next: Endpoint[]) => void
}) {
  const { sites, edit, running, go } = useLab()
  const list = toEndpoints(sites)
  return (
    <div className="stack slim">
      <div className="between">
        <b>测试模型</b>
        <button className="link" disabled={!!running} onClick={() => edit()}>
          <Plus />
          新建连接
        </button>
      </div>
      {!list.length ? (
        <div className="connectEmpty">
          <Cable />
          <div>
            <b>还没有 API 连接</b>
            <p>填写中转站地址、模型和 API Key 即可开始。</p>
          </div>
          <button onClick={() => edit()}>
            添加连接
            <ChevronRight />
          </button>
        </div>
      ) : (
        <div className="targets">
          {list.map((t) => (
            <div className="target" key={t.id}>
              <label className="check">
                <input
                  type="checkbox"
                  disabled={!!running || !t.site.ready}
                  checked={choices.some((c) => c.id === t.id)}
                  onChange={(e) =>
                    onSelect(e.target.checked ? [...choices, t] : choices.filter((c) => c.id !== t.id))
                  }
                />
                <span className="grow truncate">
                  {t.site.name}
                  <span className="sep">/</span>
                  {t.model}
                  {t.effort && ' · ' + t.effort}
                </span>
              </label>
              {!t.site.ready && (
                <button className="link" onClick={() => edit(t.site)}>
                  输入 Key
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {list.length > 0 && (
        <div className="between">
          <span className="hint">可多选，按顺序独立发送</span>
          <button className="link" disabled={!!running} onClick={() => go('sites')}>
            连接管理
            <ChevronRight />
          </button>
        </div>
      )}
    </div>
  )
}
export function useSelection() {
  const { sites, preferred } = useLab()
  const [ids, setIds] = useState<string[] | null>(null)
  const all = toEndpoints(sites).filter((t) => t.site.ready)
  const def = all.find((t) => t.id === preferred) || all[0]
  const picked = ids ? all.filter((t) => ids.includes(t.id)) : def ? [def] : []
  return {
    picked,
    picker: <Selection choices={picked} onSelect={(list) => setIds(list.map((t) => t.id))} />,
  }
}
type Prompt = { prompt: string; expected_count?: number }
export function useRun(kind: Kind | 'ping') {
  const { running, setRunning, toast } = useLab()
  const [progress, setProgress] = useState('')
  const [bytes, setBytes] = useState(0)
  const [sec, setSec] = useState(0)
  const [stopping, setStopping] = useState(false)
  const token = useRef({ stop: false, job: '' })
  const busy = running === kind
  useEffect(() => {
    if (!busy) return
    const t = Date.now()
    setSec(0)
    const timer = setInterval(() => setSec(Math.floor((Date.now() - t) / 1000)), 500)
    return () => clearInterval(timer)
  }, [busy])
  async function run(
    targets: Endpoint[],
    prompts: Prompt[],
    finish: (source: Endpoint, samples: Sample[], round: number) => Promise<void>,
    repeats = 1,
  ) {
    if (running || !targets.length || !prompts.length) return
    const state = { stop: false, job: '' }
    token.current = state
    setRunning(kind)
    setStopping(false)
    try {
      let i = 0
      const blocked = new Set<string>()
      for (let round = 0; round < repeats && !state.stop; round++) {
        const batch =
          round > 0 && kind === 'fp' ? await rpc<Prompt[]>('challenges', { count: 3 }) : prompts
        for (const target of targets) {
          if (state.stop) break
          if (blocked.has(target.id)) {
            i += batch.length
            continue
          }
          const samples: Sample[] = []
          for (const p of batch) {
            if (state.stop) break
            const job = id()
            state.job = job
            const progress = new Channel<number>()
            progress.onmessage = (n) => {
              if (state.job === job) setBytes(n)
            }
            setProgress(
              (repeats > 1 ? '第 ' + (round + 1) + ' 轮 · ' : '') +
                target.site.name +
                ' · ' +
                target.model +
                '   ' +
                ++i +
                ' / ' +
                targets.length * prompts.length * repeats,
            )
            setBytes(0)
            const start = Date.now()
            try {
              const result = await rpc<Sample>('ask', {
                query: { job, site: target.site.id, index: target.index, prompt: p.prompt, kind },
                progress,
              })
              samples.push({ ...p, ...result })
            } catch (e) {
              if (state.stop) break
              const reason = describe(e)
              samples.push({ ...p, text: '', error: reason, elapsed: Date.now() - start })
              if (/^HTTP (400|401|403|404|422|429)/.test(reason)) {
                blocked.add(target.id)
                i += batch.length - samples.length
                break
              }
            } finally {
              state.job = ''
            }
          }
          if (samples.length) await finish(target, samples, round + 1)
        }
      }
      if (state.stop) toast('已停止，已完成的回答仍可查看')
    } catch (e) {
      toast(describe(e), true)
    } finally {
      setRunning('')
      setStopping(false)
      setProgress('')
      setBytes(0)
    }
  }
  function stop() {
    setStopping(true)
    token.current.stop = true
    if (token.current.job)
      void rpc('cancel', { job: token.current.job }).catch((e) => toast(describe(e), true))
  }
  function button(label: string, onClick: () => void, count: number, disabled = false) {
    return busy ? (
      <div className="runStatus">
        <Spinner />
        <div className="grow truncate">
          {progress}
          <div className="hint">
            {sec} 秒 {bytes > 0 ? ' · 已接收 ' + (bytes / 1024).toFixed(1) + ' KiB' : ''}
          </div>
        </div>
        <button disabled={stopping} onClick={stop}>
          <Square />
          {stopping ? '正在停止' : '停止'}
        </button>
      </div>
    ) : (
      <div className="between">
        <span className="hint">
          {count ? '将发送 ' + count + ' 个请求，可能产生费用' : '请先选择模型'}
        </span>
        <button className="primary" disabled={disabled || !!running || !count} onClick={onClick}>
          <Play />
          {label}
        </button>
      </div>
    )
  }
  return { run, busy, button }
}
export function Samples({ items }: { items: Sample[] }) {
  return (
    <div className="samples">
      {items.map((s, i) => (
        <details key={i}>
          <summary>
            <ChevronDown />第 {i + 1} 次回答{' '}
            {s.error ? <span className="negative">请求失败</span> : <Check className="positive" />}
            <span className="hint">
              {s.model || ''} {s.elapsed ? (s.elapsed / 1000).toFixed(1) + ' 秒' : ''}
            </span>
          </summary>
          <div className="stack slim">
            {s.input_tokens != null && (
              <div className="hint">
                输入 {s.input_tokens} tokens · 输出 {s.output_tokens ?? '未知'} tokens{' '}
                {s.first_ms != null ? ' · 首字节 ' + s.first_ms + ' ms' : ''}
              </div>
            )}
            <div className="between">
              <b>提示词</b>
              <Copy value={s.prompt} compact />
            </div>
            <pre>{s.prompt}</pre>
            {s.error ? (
              <ErrorText value={s.error} />
            ) : (
              <>
                <div className="between">
                  <b>原始回答</b>
                  <Copy value={s.text} label="复制回答" compact />
                </div>
                <pre>{s.text}</pre>
              </>
            )}
          </div>
        </details>
      ))}
    </div>
  )
}
