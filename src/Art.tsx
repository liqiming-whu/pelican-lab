import { useEffect, useRef, useState } from 'react'
import {
  Archive,
  ArrowRight,
  Bike,
  BookOpen,
  ClipboardPaste,
  FileCode2,
  FolderOpen,
  ImagePlus,
  Plug,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import {
  buildRow,
  builtinIds,
  describe,
  detailOf,
  loadPref,
  requestOf,
  savePref,
  when,
  type Art,
  type Entry,
  type Sample,
} from './data'
import { Confirm, Copy, ErrorText, Modal, useLab, useRun, useSelection } from './ui'
import { Player, type Option } from './Player'
import { constraints, topics } from './prompts'
import { maxSVG, parseSvg } from './svg'
import coast from './assets/pelican-coast-gpt6.3astra.svg?raw'
import harbor from './assets/pelican-harbor-gemini4neon.svg?raw'
import sunset from './assets/pelican-bicycle-deepseekv4.1flash-1214.svg?raw'
const baselines: Art[] = [
  { id: 'coast', name: 'GPT-6.3 Astra', label: '海风正好', svg: coast },
  { id: 'harbor', name: 'Gemini 4 Neon', label: '金湾满载', svg: harbor },
  { id: 'sunset', name: 'DeepSeek V4.1 Flash 1214', label: '落日栈道', svg: sunset },
]
type PromptItem = (typeof topics)[number]
function importCode(file: File) {
  if (file.size > maxSVG) throw new Error('文件超过 4 MiB')
  if (!file.name.toLowerCase().endsWith('.svg')) throw new Error('请拖入 .svg 文件')
  return file.text()
}
function ImportDialog({
  close,
  initial,
  commit,
}: {
  close: () => void
  initial: File | null
  commit: (source: string, name: string, caption: string) => Promise<void>
}) {
  const input = useRef<HTMLInputElement>(null)
  const [source, setSource] = useState('')
  const [name, setName] = useState('')
  const [caption, setCaption] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function read(f: File) {
    try {
      const raw = await importCode(f)
      setSource(raw)
      setError('')
      setName(f.name.replace(/\.svg$/i, '').slice(0, 100))
    } catch (e) {
      setError(describe(e))
    }
  }
  useEffect(() => {
    if (initial) void read(initial)
  }, [initial])
  return (
    <Modal title="导入 SVG 动画" close={close} wide>
      <div className="stack">
        <input
          ref={input}
          type="file"
          accept=".svg,image/svg+xml"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void read(f)
            e.target.value = ''
          }}
        />
        <button
          className="drop"
          onClick={() => input.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            e.stopPropagation()
            const f = e.dataTransfer.files[0]
            if (f) void read(f)
          }}
        >
          <FolderOpen />
          选择或拖入 SVG 文件 <span className="hint">单份最多 4 MiB</span>
        </button>
        <div className="two">
          <label className="label">
            模型或作品名称
            <input
              placeholder="例如 GPT-6.3 Astra"
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="label">
            备注
            <input
              placeholder="选填，如来源、版本、测试题"
              maxLength={90}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
            />
          </label>
        </div>
        <label className="label">
          SVG 源码
          <textarea
            className="mono"
            rows={8}
            placeholder="也可以直接粘贴回答或 Markdown 代码块…"
            value={source}
            onChange={(e) => {
              setSource(e.target.value)
              setError('')
            }}
          />
        </label>
        <ErrorText value={error} />
        <div className="between">
          <span className="hint">加入本地作品库并保存一条历史记录</span>
          <button
            className="primary"
            disabled={busy || !source.trim()}
            onClick={async () => {
              setBusy(true)
              try {
                await commit(source, name.trim(), caption.trim())
                close()
              } catch (e) {
                setError(describe(e))
              } finally {
                setBusy(false)
              }
            }}
          >
            <ImagePlus />
            加入对照
          </button>
        </div>
      </div>
    </Modal>
  )
}

export function ArtPage() {
  const { page, artRequest, consumeArt, records, record, toast, running, settings } = useLab()
  const [active, setActive] = useState<'compare' | 'prompts' | 'gallery'>('compare')
  const [promptMode, setPromptMode] = useState<'manual' | 'api'>('manual')
  const [expanded, setExpanded] = useState(false)
  const [works, setWorks] = useState(baselines)
  const [temporary, setTemporary] = useState<Art[]>([])
  const [importing, setImporting] = useState(false)
  const [current, setCurrent] = useState<File | null>(null)
  const [drag, setDrag] = useState(false)
  const [custom, setCustom] = useState<PromptItem[]>(() => loadPref('topics', []))
  const all = [...topics, ...custom]
  const [index, setIndex] = useState(0)
  const topic = all[index]
  const [text, setText] = useState(topic.prompt)
  const [useRules, setUseRules] = useState(false)
  const [savePrompt, setSavePrompt] = useState(false)
  const [promptName, setPromptName] = useState('')
  const [remove, setRemove] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const { picked, picker } = useSelection()
  const api = useRun('art')
  const prompt = text.trim() + (useRules ? '\n\n' + constraints : '')
  const archive = records.filter((r) => r.kind === 'art' && !r.failed)
  const choices: Option[] = [
    ...baselines,
    ...temporary,
    ...archive.map((r) => ({ id: r.id, name: r.model, label: r.summary + ' · ' + when(r.at) })),
  ]
  function selectPrompt(i: number) {
    setIndex(i)
    setText(all[i].prompt)
    setUseRules(i > 0)
  }
  function add(file?: File) {
    setCurrent(file ?? null)
    setImporting(true)
  }
  function compare(images: Art[]) {
    setWorks(images)
    setActive('compare')
  }
  function include(images: Art[]) {
    if (!images.length) return
    const primary = images.slice(0, 3)
    if (primary.length === 1)
      primary.push(...baselines.filter((x) => x.id !== primary[0].id).slice(0, 2))
    compare(primary)
  }
  async function pick(ids: string[]) {
    try {
      const result = await Promise.all(
        [...new Set(ids)].map(async (key) => {
          const local = [...baselines, ...temporary].find((w) => w.id === key)
          if (local) return local
          const choice = choices.find((w) => w.id === key)
          const detail = await detailOf(key)
          if (!choice || !detail.svg) throw new Error('这条历史记录没有可播放的作品')
          return { ...choice, svg: detail.svg }
        }),
      )
      if (result.length === 1) include(result)
      else if (result.length >= 2) compare(result.slice(0, 3))
    } catch (e) {
      toast(describe(e), true)
    }
  }
  useEffect(() => {
    if (artRequest && page === 'art') {
      void pick(artRequest)
      consumeArt()
    }
  }, [artRequest, page])
  useEffect(() => {
    if (works.some((w) => !choices.some((c) => c.id === w.id))) setWorks(baselines)
  }, [records])
  useEffect(() => {
    if (page !== 'art') {
      setExpanded(false)
      setDrag(false)
    }
  }, [page])
  useEffect(() => {
    if (page !== 'art' || importing) return
    function over(e: DragEvent) {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault()
        setDrag(true)
      }
    }
    function leave(e: DragEvent) {
      if (!e.relatedTarget) setDrag(false)
    }
    function drop(e: DragEvent) {
      const f = e.dataTransfer?.files[0]
      setDrag(false)
      if (f) {
        e.preventDefault()
        add(f)
      }
    }
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [page, importing])
  async function commit(source: string, name: string, caption: string) {
    const svg = parseSvg(source).code
    const title = name || '手动作品 ' + (archive.length + 1)
    const label = caption || '导入作品'
    const sample: Sample = { text: svg, prompt: '手动导入，未指定原始提示词' }
    const meta = buildRow('art', [sample], title, label)
    await record({ meta, detail: { samples: [], svg, note: caption } }, true)
    include([{ id: meta.id, name: title, label, svg }])
  }
  async function generate() {
    setErrors([])
    const created: Art[] = []
    await api.run(picked, [{ prompt }], async (target, samples) => {
      const sample = samples[0]
      let svg = ''
      if (!sample.error) {
        try {
          svg = parseSvg(sample.text).code
        } catch (e) {
          sample.error = describe(e)
        }
      }
      const meta = buildRow('art', samples, target, sample.error ? '未生成可用动画' : topic.name)
      const entry: Entry = {
        meta,
        detail: { samples, svg, topic: topic.name, request: requestOf(target) },
      }
      await record(entry)
      if (sample.error) {
        setErrors((prev) => [...prev, target.model + ' · ' + sample.error])
        return
      }
      const work = { id: meta.id, name: target.model, label: target.site.name + ' · ' + topic.name, svg }
      if (!settings.history) setTemporary((prev) => [work, ...prev])
      created.push(work)
    })
    if (created.length) {
      include(created)
      toast('已生成 ' + created.length + ' 份作品，可在作品库切换')
    }
  }
  const gallery = (choice: Option) => {
    const included = works.some((w) => w.id === choice.id)
    return (
      <div className="galleryItem" key={choice.id}>
        <span className="miniIcon art">
          <FileCode2 />
        </span>
        <div className="grow truncate">
          <b>{choice.name}</b>
          <div className="hint truncate">
            {choice.label} {builtinIds.includes(choice.id) ? ' · 内置基准' : ''}
          </div>
        </div>
        <button
          className="minor"
          onClick={() =>
            void pick([choice.id, ...baselines.filter((x) => x.id !== choice.id).map((x) => x.id)])
          }
        >
          与基准对照
        </button>
        {included ? (
          <span className="pill">已选</span>
        ) : (
          <button
            className="ghost"
            onClick={() => void pick([choice.id, ...works.map((w) => w.id).slice(0, 2)])}
          >
            加入对照
            <ArrowRight />
          </button>
        )}
      </div>
    )
  }
  return (
    <div className="stack">
      <div className="between">
        <div className="tabs">
          <button aria-pressed={active === 'compare'} onClick={() => setActive('compare')}>
            <Bike />
            动画对照
          </button>
          <button aria-pressed={active === 'prompts'} onClick={() => setActive('prompts')}>
            <BookOpen />
            提示词与生成
          </button>
          <button aria-pressed={active === 'gallery'} onClick={() => setActive('gallery')}>
            <Archive />
            作品库 · {choices.length}
          </button>
        </div>
        <button className="primary" onClick={() => add()}>
          <Upload />
          导入 SVG
        </button>
      </div>
      {api.busy && active !== 'prompts' && (
        <button className="link" onClick={() => setActive('prompts')}>
          正在生成动画，查看进度 →
        </button>
      )}
      {active === 'compare' && (
        <>
          <Player
            works={works}
            choices={choices}
            pick={(ids) => void pick(ids)}
            expanded={expanded}
            setExpanded={setExpanded}
            add={() => add()}
            toolbar={
              <button
                className="icon ghost"
                aria-label="恢复基准"
                title="恢复三份基准"
                onClick={() => compare(baselines)}
              >
                <RotateCcw />
              </button>
            }
          />
          <div className="between">
            <span className="hint">同一时间轴，保留各自的画幅与动画周期。拖动进度条会暂停播放。</span>
            <button className="link" onClick={() => setActive('prompts')}>
              去复制提示词
              <ArrowRight />
            </button>
          </div>
        </>
      )}
      {active === 'gallery' && (
        <section className="panel stack">
          <div className="between">
            <h3>本地作品库</h3>
            <span className="hint">导入作品与历史记录共用一份数据</span>
          </div>
          <div>{choices.map(gallery)}</div>
        </section>
      )}
      {active === 'prompts' && (
        <div className="topicLayout">
          <section className="panel topicList">
            <h3>骑车变体</h3>
            {all.map((p, i) => (
              <button
                key={i}
                disabled={api.busy}
                aria-pressed={index === i}
                onClick={() => selectPrompt(i)}
              >
                <span className="mono">{(i + 1).toString().padStart(2, '0')}</span>
                <div>
                  <b>{p.name}</b>
                  <small>{p.focus}</small>
                </div>
              </button>
            ))}
          </section>
          <section className="panel stack">
            <div className="between">
              <h3>{topic.name}</h3>
              <div className="cluster">
                {index >= topics.length && (
                  <button
                    className="icon ghost"
                    title="删除自定义题目"
                    disabled={api.busy}
                    onClick={() => setRemove(true)}
                  >
                    <Trash2 />
                  </button>
                )}
                <button
                  className="minor"
                  disabled={!text.trim()}
                  onClick={() => {
                    setPromptName('')
                    setSavePrompt(true)
                  }}
                >
                  <Save />
                  另存为
                </button>
              </div>
            </div>
            <label className="label">
              提示词
              <textarea
                rows={6}
                disabled={api.busy}
                value={text}
                maxLength={12000}
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={useRules}
                disabled={api.busy}
                onChange={(e) => setUseRules(e.target.checked)}
              />
              附加统一 SVG 输出约束
            </label>
            {useRules && <p className="hint">{constraints}</p>}
            <div className="line" />
            <div className="tabs">
              <button
                aria-pressed={promptMode === 'manual'}
                disabled={!!running}
                onClick={() => setPromptMode('manual')}
              >
                <ClipboardPaste />
                手动生成
              </button>
              <button
                aria-pressed={promptMode === 'api'}
                disabled={!!running}
                onClick={() => setPromptMode('api')}
              >
                <Plug />
                API 生成
              </button>
            </div>
            {promptMode === 'manual' ? (
              <div className="between">
                <button onClick={() => add()}>
                  <Upload />
                  导入模型回答
                </button>
                <Copy value={text.trim() ? prompt : ''} primary />
              </div>
            ) : (
              <>
                {picker}
                <div className="hint">
                  长篇 SVG 需要较高的输出上限。请求最多等待 10 分钟，作品只做人工对照。
                </div>
                {api.button('生成动画', () => void generate(), picked.length, !text.trim())}
              </>
            )}
            {errors.map((s, i) => (
              <ErrorText key={i} value={s} />
            ))}
          </section>
        </div>
      )}
      {drag && (
        <div className="dropCover">
          <Upload />
          松开以导入 SVG
        </div>
      )}
      {importing && <ImportDialog close={() => setImporting(false)} initial={current} commit={commit} />}
      {savePrompt && (
        <Modal title="另存为自定义提示词" close={() => setSavePrompt(false)}>
          <div className="stack">
            <label className="label">
              名称
              <input value={promptName} maxLength={60} onChange={(e) => setPromptName(e.target.value)} />
            </label>
            <div className="actions">
              <button onClick={() => setSavePrompt(false)}>
                <X />
                取消
              </button>
              <button
                className="primary"
                disabled={!promptName.trim()}
                onClick={() => {
                  const next = [
                    ...custom,
                    { name: promptName.trim(), focus: '自定义', level: 0, prompt: text.trim() },
                  ]
                  savePref('topics', next)
                  setCustom(next)
                  setIndex(all.length)
                  setSavePrompt(false)
                }}
              >
                保存
              </button>
            </div>
          </div>
        </Modal>
      )}
      {remove && (
        <Confirm
          title="删除这条提示词？"
          body="已生成的动画会保留。"
          close={() => setRemove(false)}
          yes={() => {
            const next = custom.filter((_, i) => i !== index - topics.length)
            savePref('topics', next)
            setCustom(next)
            selectPrompt(0)
            setRemove(false)
          }}
        />
      )}
    </div>
  )
}
