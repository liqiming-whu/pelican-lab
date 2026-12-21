import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeftRight,
  BookOpenCheck,
  Code2,
  Columns2,
  Columns3,
  Download,
  FileText,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  StepForward,
  Upload,
} from 'lucide-react'
import { describe, save, type Art } from './data'
import { mountFrame, sandbox, type FrameHandle } from './svg'
import { Copy, ErrorText, Modal, useLab } from './ui'
import { review, reviewText } from './prompts'

export type Option = Pick<Art, 'name' | 'label' | 'id'>
export function Viewer({
  art,
  active,
  onReady,
}: {
  art: Art
  active: boolean
  onReady: (frame: FrameHandle) => void
}) {
  const [error, setError] = useState('')
  return (
    <div className="viewer">
      <iframe
        sandbox="allow-same-origin"
        title={art.name + ' 动画'}
        tabIndex={-1}
        srcDoc={sandbox}
        onLoad={(e) => {
          try {
            const handle = mountFrame(e.currentTarget, art.svg)
            onReady(handle)
            setError('')
          } catch (ex) {
            setError(describe(ex))
          }
        }}
        style={{ visibility: active ? 'visible' : 'hidden' }}
      />
      {error && <ErrorText value={error} />}
    </div>
  )
}
function ReviewDialog({ works, close }: { works: Art[]; close: () => void }) {
  const [blind, setBlind] = useState(true)
  const { toast } = useLab()
  const text = reviewText(works, blind)
  return (
    <Modal title="交给其他模型评价" close={close} wide>
      <div className="stack">
        <p className="hint">只在本地整理材料。手动复制或导出后，可自行发送给任意模型。</p>
        <div className="softBox">
          <pre className="prompt">{review}</pre>
        </div>
        <div className="stack slim">
          {works.map((w, i) => (
            <div key={i} className="between">
              <b>
                作品 {String.fromCharCode(65 + i)} · {w.name}
              </b>
              <span className="hint">{(new Blob([w.svg]).size / 1024).toFixed(1)} KiB</span>
            </div>
          ))}
        </div>
        <label className="check">
          <input type="checkbox" checked={blind} onChange={(e) => setBlind(e.target.checked)} />
          隐藏标题与模型标签
        </label>
        <div className="hint">
          会去掉标题、描述、注释和元数据。图形文字、元素 ID 等仍可能包含署名。材料较长时，建议导出
          Markdown 后上传。
        </div>
        <div className="actions wrap">
          <button onClick={() => void save('Pelican-Review.md', text, toast)}>
            <FileText />
            导出 Markdown
          </button>
          <Copy value={review} label="仅复制评价词" />
          <Copy value={text} primary label="复制评价词与源码" />
        </div>
      </div>
    </Modal>
  )
}
export function Player({
  works,
  choices,
  pick,
  expanded,
  setExpanded,
  add,
  toolbar,
}: {
  works: Art[]
  choices: Option[]
  pick: (ids: string[]) => void
  expanded: boolean
  setExpanded: (v: boolean) => void
  add: () => void
  toolbar?: ReactNode
}) {
  const { page, toast } = useLab()
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState(1)
  const [inspect, setInspect] = useState<Art>()
  const [reviewing, setReviewing] = useState(false)
  const frames = useRef(new Map<string, FrameHandle>())
  const t = useRef(0)
  const [at, setAt] = useState(0)
  const [span, setSpan] = useState(8)
  const active = page === 'art'
  const key = works.map((w) => w.id).join('|')
  const ids = works.map((w) => w.id)
  function seek(next: number) {
    t.current = next
    frames.current.forEach((f) => f.seek(next))
    setAt(next)
  }
  useEffect(() => {
    for (const id of frames.current.keys()) if (!key.split('|').includes(id)) frames.current.delete(id)
    seek(0)
    setSpan(Math.max(8, ...Array.from(frames.current.values(), (f) => f.duration)))
  }, [key])
  useEffect(() => {
    if (!playing || !active || inspect || reviewing) return
    let raf = 0,
      prev = performance.now(),
      last = 0
    function frame(now: number) {
      if (now - prev >= 1000 / 48) {
        t.current += (Math.min(now - prev, 150) * speed) / 1000
        frames.current.forEach((f) => f.seek(t.current))
        if (now - last >= 80) {
          setAt(t.current)
          last = now
        }
        prev = now
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [playing, speed, active, reviewing, inspect])
  useEffect(() => {
    if (!expanded) return
    function leave(e: KeyboardEvent) {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) setExpanded(false)
    }
    window.addEventListener('keydown', leave)
    return () => window.removeEventListener('keydown', leave)
  }, [expanded, setExpanded])
  const addThird = () => {
    const next = choices.find((x) => !ids.includes(x.id))
    if (!next) {
      add()
      return
    }
    pick([...ids, next.id])
  }
  const extent = Math.max(8, Math.ceil(span)) * (1 + Math.floor(at / Math.max(8, Math.ceil(span))))
  return (
    <section className={'player panel ' + (expanded ? 'expanded' : '')}>
      <div className="between">
        <div className="cluster">
          <div className="tabs small">
            <button aria-pressed={works.length === 2} onClick={() => pick(ids.slice(0, 2))}>
              <Columns2 />
              双栏
            </button>
            <button
              aria-pressed={works.length === 3}
              onClick={() => {
                if (works.length < 3) addThird()
              }}
            >
              <Columns3 />
              三栏
            </button>
          </div>
          <button
            className="icon ghost"
            title="交换前两栏"
            aria-label="交换前两栏"
            onClick={() => pick([ids[1], ids[0], ...ids.slice(2)])}
          >
            <ArrowLeftRight />
          </button>
        </div>
        <div className="cluster">
          {toolbar}
          <button className="minor" onClick={() => setReviewing(true)}>
            <BookOpenCheck />
            复制评价材料
          </button>
          <button
            className="icon ghost"
            title={expanded ? '退出大图' : '大图对照'}
            aria-label={expanded ? '退出大图' : '大图对照'}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? <Minimize /> : <Maximize />}
          </button>
        </div>
      </div>
      <div className={'stages ' + (works.length === 3 ? 'three' : '')}>
        {works.map((w, i) => (
          <div className="stage" key={w.id}>
            <div className="strip">
              <span className="letter">{String.fromCharCode(65 + i)}</span>
              <select
                aria-label={'画面 ' + String.fromCharCode(65 + i)}
                title={w.name + ' · ' + w.label}
                value={w.id}
                onChange={(e) => {
                  const v = e.target.value
                  if (v === '+') {
                    add()
                    return
                  }
                  const other = ids.indexOf(v)
                  const next = ids.slice()
                  next[i] = v
                  if (other >= 0) next[other] = ids[i]
                  pick(next)
                }}
              >
                {choices.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name} · {x.label}
                  </option>
                ))}
                <option value="+">＋ 导入新作品</option>
              </select>
            </div>
            <Viewer
              art={w}
              active={active}
              onReady={(handle) => {
                frames.current.set(w.id, handle)
                handle.seek(t.current)
                setSpan(Math.max(8, ...Array.from(frames.current.values(), (f) => f.duration)))
              }}
            />
            <div className="stageBar">
              <span className="hint truncate" title={w.label}>
                {w.label}
              </span>
              <button
                className="ghost icon"
                title="查看源码"
                aria-label="查看源码"
                onClick={() => setInspect(w)}
              >
                <Code2 />
              </button>
              <Copy value={w.svg} label="复制源码" compact />
              <button
                className="icon ghost"
                title="导出 SVG"
                aria-label="导出 SVG"
                onClick={() => void save(w.name + '.svg', w.svg, toast)}
              >
                <Download />
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className="controls">
        <button
          className="circle primary"
          title={playing ? '同步暂停' : '同步播放'}
          aria-label={playing ? '同步暂停' : '同步播放'}
          onClick={() => setPlaying(!playing)}
        >
          {playing ? <Pause /> : <Play />}
        </button>
        <button className="icon ghost" title="回到开头" aria-label="回到开头" onClick={() => seek(0)}>
          <RotateCcw />
        </button>
        <button
          className="icon ghost"
          title="前进 1/30 秒"
          aria-label="前进一步"
          onClick={() => {
            setPlaying(false)
            seek(t.current + 1 / 30)
          }}
        >
          <StepForward />
        </button>
        <span className="mono">{at.toFixed(2)} s</span>
        <input
          className="scrub"
          type="range"
          aria-label="同步时间轴"
          min={0}
          max={extent}
          step="0.01"
          value={at}
          onChange={(e) => {
            setPlaying(false)
            seek(+e.target.value)
          }}
        />
        <select aria-label="播放速度" value={speed} onChange={(e) => setSpeed(+e.target.value)}>
          {[0.25, 0.5, 1, 1.5, 2].map((s) => (
            <option key={s} value={s}>
              {s}×
            </option>
          ))}
        </select>
        <button className="minor" onClick={add}>
          <Upload />
          导入
        </button>
      </div>
      {inspect && (
        <Modal title={inspect.name + ' · SVG 源码'} close={() => setInspect(undefined)} wide>
          <div className="stack">
            <textarea className="mono" readOnly value={inspect.svg} rows={18} />
            <div className="actions">
              <Copy value={inspect.svg} primary label="复制源码" />
            </div>
          </div>
        </Modal>
      )}
      {reviewing && <ReviewDialog works={works} close={() => setReviewing(false)} />}
    </section>
  )
}
