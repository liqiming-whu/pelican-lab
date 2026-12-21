import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  ArrowUpRight,
  Bike,
  Cable,
  Candy,
  CheckCircle2,
  ChevronRight,
  ClipboardPaste,
  Database,
  Fingerprint,
  History,
  Info,
  LayoutDashboard,
  Moon,
  Plug,
  Plus,
  Settings2,
  ShieldCheck,
  Sun,
  X,
  type LucideIcon,
} from 'lucide-react'
import {
  builtinIds,
  describe,
  loadPref,
  rpc,
  savePref,
  stamp,
  titles,
  type Site,
  type Catalog,
  type Page,
  type Row,
  type Settings,
  type Mode,
  type Version,
  type Entry,
} from './data'
import { AppContext, Spinner, useLab } from './ui'
import { SitesPage, SiteDialog } from './Sites'
const ArtPage = lazy(() => import('./Art').then((m) => ({ default: m.ArtPage })))
import { FingerprintPage, CandyPage } from './Tests'
import { HistoryPage, RecordDialog, Rows } from './History'
import { LibraryPage, Preferences } from './Library'
import mascot from './assets/mark.svg'
import coast from './assets/pelican-coast-gpt6.3astra.svg'
import './styles.css'

function Home() {
  const { go, records, settings, catalog, showArt } = useLab()
  return (
    <div className="home stack">
      <section className="hero">
        <div className="seascape" aria-hidden="true">
          <svg viewBox="0 0 640 300" preserveAspectRatio="none">
            <g fill="none" strokeLinecap="round">
              <path
                d="M338 225Q410 220 497 223M424 214h37M482 215h39M280 230h103M154 227h61M385 239h65M120 244h42M400 195h24M473 255h94"
                stroke="#fff8d9"
                strokeWidth="2"
              />
              <path
                d="M180 271L302 268M380 254l75 2M55 231h15M269 217h54M373 215h32"
                stroke="#69b8b2"
                strokeWidth="2"
              />
              <path
                d="M433 62q10 -3 17 5q7 -11 15 -11m-52 -15q6 -2 11 3q4 -7 9 -6M480 86q4 -3 8 2q3 -6 9 -6"
                stroke="#40858a"
                strokeWidth="2"
              />
            </g>
            <path
              d="M392 192L433 174 448 175 472 164 520 177 561 169 638 195Z"
              fill="#7bc2b0"
              opacity=".45"
            />
            <path d="M485 173l-17 30 18 -2z" fill="#fff9d8" />
            <path d="M487 178v22h13zM463 204h41l-7 5h-29z" fill="#ef8960" />
          </svg>
        </div>
        <img className="coast" src={coast} alt="海风正好 · 戴绿帽子、系红围巾的鹈鹕在海边骑车" />
        <div className="heroCopy">
          <div className="kicker">
            <Fingerprint /> DUBIAS <span /> {catalog.current.count} 个参考模型
          </div>
          <h2>检测模型指纹</h2>
          <p>通过三组数字回答，比对模型家族和候选排名。</p>
          <div className="cluster">
            <button className="primary" onClick={() => go('fp', 'manual')}>
              <ClipboardPaste />
              手动检测
            </button>
            <button onClick={() => go('fp', 'api')}>
              <Plug />
              API 直连
            </button>
          </div>
        </div>
      </section>
      <div className="quickCards">
        <button onClick={() => go('candy', 'manual')} className="feature">
          <span className="tile candy">
            <Candy />
          </span>
          <div>
            <h3>糖果推理</h3>
            <p>复制原题或多轮测试，核对答案</p>
          </div>
          <ArrowUpRight />
        </button>
        <button onClick={() => showArt(builtinIds)} className="feature">
          <span className="tile art">
            <Bike />
          </span>
          <div>
            <h3>鹈鹕实验室</h3>
            <p>8 道骑车变体，双栏或三栏同步播放</p>
          </div>
          <ArrowUpRight />
        </button>
      </div>
      <section className="recent panel">
        <div className="between">
          <h3>
            <History />
            最近检测
          </h3>
          <button className="link" onClick={() => go('history')}>
            全部记录
            <ArrowRight />
          </button>
        </div>
        {records.length ? (
          <Rows rows={records.slice(0, 4)} />
        ) : (
          <div className="homeBlank">
            <span>
              <History />
            </span>
            <div>
              <b>还没有检测记录</b>
              <p>
                {settings.history
                  ? '完成检测后，模型、结果和回答会保存在这台电脑上。'
                  : '自动保存已关闭。你可以在设置里重新开启。'}
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}

const icons: Record<Page, LucideIcon> = {
  home: LayoutDashboard,
  fp: Fingerprint,
  candy: Candy,
  art: Bike,
  history: History,
  sites: Cable,
  bank: Database,
  settings: Settings2,
}
const defaults: Settings = { theme: 'light', automatic: 'off', mirror: false, history: true }
const autoKey = (mirror: boolean) => 'lastUpdate.' + (mirror ? 'mirror' : 'main')
function App() {
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [sites, setSites] = useState<Site[]>([])
  const [records, setRecords] = useState<Row[]>([])
  const [settings, setSettings] = useState<Settings>(() => ({
    ...defaults,
    ...loadPref('settings', {}),
  }))
  const [systemDark, setSystemDark] = useState(matchMedia('(prefers-color-scheme:dark)').matches)
  const [page, setPage] = useState<Page>('home')
  const [visited, setVisited] = useState<Set<Page>>(() => new Set(['home']))
  const [editor, setEditor] = useState<{ site?: Site }>()
  const [detail, setDetail] = useState<Row>()
  const [mode, setMode] = useState<Mode>('manual')
  const [preferred, setPreferred] = useState('')
  const [running, setRunning] = useState('')
  const [available, setAvailable] = useState<Version | null>(null)
  const [artRequest, setArtRequest] = useState<string[] | null>(null)
  const [message, setMessage] = useState({ text: '', warn: false })
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [error, setError] = useState('')
  const main = useRef<HTMLElement>(null)
  const dark = settings.theme === 'dark' || (settings.theme === 'system' && systemDark)
  const toast = useCallback((text: string, warn = false) => {
    clearTimeout(timer.current)
    setMessage({ text, warn })
    timer.current = setTimeout(() => setMessage({ text: '', warn: false }), warn ? 7500 : 3500)
  }, [])
  const refreshSites = async () => setSites(await rpc<Site[]>('sites'))
  const refreshRecords = async () => setRecords(await rpc<Row[]>('history'))
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme:dark)')
    const onChange = () => setSystemDark(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  }, [dark])
  useEffect(() => {
    async function init() {
      const [cat, storage] = await Promise.all([
        rpc<Catalog>('catalog'),
        rpc<{ fallback: boolean }>('storage_info'),
        refreshSites(),
        refreshRecords(),
      ])
      setCatalog(cat)
      if (storage.fallback)
        toast('用户目录不可写，本次数据保存在程序旁的 PelicanLab-data，详见设置。', true)
      if (cat.warning) toast(cat.warning, true)
      const { automatic, mirror } = settings
      if (automatic === 'off' || Date.now() - loadPref(autoKey(mirror), 0) < 86400000) return
      try {
        const result = await rpc<Version>('check_bank', { mirror })
        if (result.id !== cat.current.id && result.built_at >= cat.current.built_at) {
          if (automatic === 'install') {
            const next = await rpc<Catalog>('update_bank', { mirror, expected: result.id })
            setCatalog(next)
            toast('已更新 Dubias 参考库')
          } else {
            setAvailable(result)
            toast('Dubias 有新参考库，请在「参考库」查看')
          }
        }
        savePref(autoKey(mirror), Date.now())
      } catch (e) {
        toast('自动更新失败，继续使用本地版本。' + describe(e), true)
      }
    }
    void init().catch((e) => setError(describe(e)))
  }, [toast])
  if (!catalog)
    return (
      <div className="startup">
        <img src={mascot} width={68} />
        <h2>Pelican Lab</h2>
        {error ? (
          <>
            <p>{error}</p>
            <button onClick={() => location.reload()}>重新打开</button>
          </>
        ) : (
          <Spinner />
        )}
      </div>
    )
  function change(v: Partial<Settings>) {
    const next = { ...settings, ...v }
    if (next.mirror !== settings.mirror) setAvailable(null)
    savePref('settings', next)
    setSettings(next)
  }
  async function record(entry: Entry, always = false) {
    if (!always && !settings.history) return
    try {
      await rpc('save_record', { ...entry })
      setRecords((old) => [entry.meta, ...old])
    } catch (e) {
      if (always) throw e
      toast('未写入历史 · ' + describe(e), true)
    }
  }
  function go(target: Page, manual?: Mode) {
    if (manual && !running) setMode(manual)
    setPage(target)
    setVisited((prev) => new Set([...prev, target]))
    main.current?.scrollTo(0, 0)
  }
  function showArt(ids: string[]) {
    setArtRequest(ids)
    go('art')
  }
  function edit(site?: Site) {
    if (running) {
      toast('正在测试，请等待请求结束后再编辑连接')
      return
    }
    setEditor({ site })
  }
  function nav(key: Page) {
    const Icon = icons[key]
    return (
      <button
        key={key}
        className="nav"
        aria-current={page === key ? 'page' : undefined}
        onClick={() => go(key)}
      >
        <Icon />
        {titles[key]}
        {running === (key === 'sites' ? 'ping' : key) && <Spinner />}
        {key === 'bank' && available && <i className="dot" />}
      </button>
    )
  }
  const pages: Record<Page, ReactNode> = {
    home: <Home />,
    fp: <FingerprintPage />,
    candy: <CandyPage />,
    art: (
      <Suspense fallback={<Spinner />}>
        <ArtPage />
      </Suspense>
    ),
    sites: <SitesPage />,
    history: <HistoryPage />,
    bank: <LibraryPage available={available} setAvailable={setAvailable} />,
    settings: <Preferences />,
  }
  return (
    <AppContext.Provider
      value={{
        page,
        go,
        mode,
        setMode,
        sites,
        edit,
        refreshSites,
        preferred,
        setPreferred,
        catalog,
        setCatalog,
        settings,
        change,
        records,
        record,
        refreshRecords,
        open: setDetail,
        showArt,
        artRequest,
        consumeArt: () => setArtRequest(null),
        toast,
        running,
        setRunning,
      }}
    >
      <div className="shell">
        <aside>
          <button className="brand" onClick={() => go('home')}>
            <img width="43" height="43" src={mascot} alt="" />
            Pelican Lab
          </button>
          <nav>
            {nav('home')}
            <div className="navLabel">检测工具</div>
            {nav('fp')}
            {nav('candy')}
            {nav('art')}
            <div className="navLabel">数据与连接</div>
            {nav('history')}
            {nav('sites')}
            {nav('bank')}
          </nav>
          <div className="foot">
            <button className="libraryStatus" onClick={() => go('bank')}>
              <div className="cluster">
                <i className="dot" />
                本地指纹库
                <ChevronRight />
              </div>
              <div>
                {catalog.current.count} 个模型 · {stamp(catalog.current.built_at)}
              </div>
            </button>
            {nav('settings')}
          </div>
        </aside>
        <main ref={main}>
          <header>
            <h1>{titles[page]}</h1>
            <div className="cluster">
              {page === 'home' && (
                <span className="private">
                  <ShieldCheck />
                  本地分析
                </span>
              )}
              <button
                className="ghost icon"
                title={dark ? '切换浅色' : '切换深色'}
                aria-label="切换主题"
                onClick={() => change({ theme: dark ? 'light' : 'dark' })}
              >
                {dark ? <Sun /> : <Moon />}
              </button>
              {!['sites', 'settings', 'bank'].includes(page) && (
                <button
                  className="minor"
                  disabled={!!running}
                  onClick={() => (sites.length ? go('sites') : edit())}
                >
                  {sites.length ? <Cable /> : <Plus />}
                  {sites.length ? '管理连接' : '新建连接'}
                </button>
              )}
            </div>
          </header>
          <div className="content">
            {Array.from(visited).map((k) => (
              <div key={k} hidden={page !== k}>
                {pages[k]}
              </div>
            ))}
          </div>
        </main>
      </div>
      <datalist id="refModels">
        {catalog.models.map((m) => (
          <option key={m.id} value={m.id} />
        ))}
      </datalist>
      {editor && <SiteDialog site={editor.site} close={() => setEditor(undefined)} />}
      {detail && <RecordDialog row={detail} close={() => setDetail(undefined)} />}
      {message.text && (
        <div className={'toast ' + (message.warn ? 'alert' : '')} role="status">
          {message.warn ? <Info /> : <CheckCircle2 />}
          {message.text}
          <button aria-label="关闭通知" onClick={() => setMessage({ text: '', warn: false })}>
            <X />
          </button>
        </div>
      )}
    </AppContext.Provider>
  )
}

class Boundary extends Component<{ children: ReactNode }, { message: string }> {
  state = { message: '' }
  static getDerivedStateFromError(error: Error) {
    return { message: error.message || '界面加载失败' }
  }
  render() {
    return this.state.message ? (
      <div className="startup">
        <h2>无法显示页面</h2>
        <p>{this.state.message}</p>
        <button onClick={() => location.reload()}>重新打开</button>
      </div>
    ) : (
      this.props.children
    )
  }
}
createRoot(document.getElementById('root')!).render(
  <Boundary>
    <App />
  </Boundary>,
)
