import { useEffect, useMemo, useState } from 'react'
import {
  BookOpen,
  CheckCircle2,
  Database,
  Download,
  History,
  Monitor,
  Moon,
  RefreshCw,
  Search,
  ShieldCheck,
  Sun,
} from 'lucide-react'
import { describe, rpc, stamp, type Settings, type Catalog, type Version } from './data'
import { Copy, ErrorText, Modal, Spinner, useLab } from './ui'
import dubias from '../licenses/Dubias-MIT.txt?raw'
import candy from '../licenses/Candy-Eval-MIT.txt?raw'
import lucide from '../licenses/Lucide.txt?raw'
import reactLicense from '../licenses/React-MIT.txt?raw'
import tauriLicense from '../licenses/Tauri-MIT.txt?raw'
export function LibraryPage({
  available,
  setAvailable,
}: {
  available: Version | null
  setAvailable: (s: Version | null) => void
}) {
  const { catalog, setCatalog, toast, settings, change, running } = useLab()
  const [working, setWorking] = useState(false)
  const [search, setSearch] = useState('')
  const [family, setFamily] = useState('')
  const [error, setError] = useState('')
  const [checked, setChecked] = useState(false)
  const { current, models, versions } = catalog
  const families = useMemo(() => [...new Set(models.map((m) => m.family_name))].sort(), [models])
  const matches = models.filter(
    (m) =>
      (!family || m.family_name === family) &&
      [m.id, m.display_name, m.family_name]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase().trim()),
  )
  const total = models.reduce((n, m) => n + m.response_count, 0)
  async function check() {
    setWorking(true)
    setError('')
    setAvailable(null)
    setChecked(false)
    try {
      const v = await rpc<Version>('check_bank', { mirror: settings.mirror })
      setChecked(true)
      if (v.id !== current.id) setAvailable(v)
      else toast('当前检测器与更新源一致')
    } catch (e) {
      setError(describe(e))
    } finally {
      setWorking(false)
    }
  }
  async function activate(v: Version, online = false) {
    setWorking(true)
    setError('')
    try {
      const result = online
        ? await rpc<Catalog>('update_bank', { expected: v.id, mirror: settings.mirror })
        : await rpc<Catalog>('switch_bank', { id: v.id })
      setCatalog(result)
      setAvailable(null)
      setChecked(false)
      if (!online && settings.automatic === 'install') change({ automatic: 'check' })
      toast('已切换到 ' + stamp(result.current.built_at) + ' 版参考库')
    } catch (e) {
      setError(describe(e))
    } finally {
      setWorking(false)
    }
  }
  return (
    <div className="stack">
      <section className="panel stack">
        <div className="between">
          <div className="cluster">
            <span className="miniIcon fp">
              <Database />
            </span>
            <div>
              <h3>Dubias 官方指纹库</h3>
              <p className="hint">
                构建日期 {stamp(current.built_at)} · lmfpd 0.4.0 ·{' '}
                {current.builtin ? '内置版本' : '本地更新版本'}
              </p>
            </div>
          </div>
          <button className="primary" onClick={() => void check()} disabled={working}>
            {working ? <Spinner /> : <RefreshCw />}检查更新
          </button>
        </div>
        <div className="metrics">
          <div>
            <strong>{models.length}</strong> 参考模型
          </div>
          <div>
            <strong>{families.length}</strong> 模型家族
          </div>
          <div>
            <strong>{total.toLocaleString()}</strong> 参考回答
          </div>
          <div className="positive">
            <ShieldCheck /> 已校验
          </div>
        </div>
        <div className="hint mono wrapText">SHA-256 · {current.id}</div>
        {checked && !available && (
          <span className="positive">
            <CheckCircle2 /> 当前版本与更新源一致
          </span>
        )}
        {available && available.id !== current.id && (
          <div className="between softBox">
            <b>
              更新源 · {stamp(available.built_at)} · {available.count} 个模型
            </b>
            {available.built_at >= current.built_at ? (
              <button disabled={working || !!running} onClick={() => void activate(available, true)}>
                <Download />
                下载并切换
              </button>
            ) : (
              <span className="hint">更新源版本较旧，保留当前库</span>
            )}
          </div>
        )}
        <ErrorText value={error || catalog.warning || ''} />
        <details>
          <summary>
            <History />
            本地版本与回退 · {versions.length}
          </summary>
          {versions.map((v) => (
            <div className="targetLine" key={v.id}>
              <span>
                {stamp(v.built_at)} · {v.count} 个模型 {v.builtin ? ' · 内置' : ''}{' '}
                <span className="hint mono">{v.id.slice(0, 12)}</span>
              </span>
              {v.id === current.id ? (
                <span className="pill">正在使用</span>
              ) : (
                <button
                  className="minor"
                  disabled={working || !!running}
                  onClick={() => void activate(v)}
                >
                  切换至此版本
                </button>
              )}
            </div>
          ))}
          <p className="hint">
            历史结果保留原始库版本。回退后会关闭自动安装，避免下次启动时覆盖你的选择。
          </p>
        </details>
      </section>
      <section className="panel stack">
        <div className="between">
          <h3>
            收录模型 <span className="subtle">{matches.length}</span>
          </h3>
          <div className="cluster">
            <label className="search">
              <Search />
              <input
                type="search"
                placeholder="搜索模型名称"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <select aria-label="筛选家族" value={family} onChange={(e) => setFamily(e.target.value)}>
              <option value="">全部家族</option>
              {families.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </div>
        </div>
        <table>
          <thead>
            <tr>
              <th>模型名称</th>
              <th>模型家族</th>
              <th>参考回答数</th>
            </tr>
          </thead>
          <tbody>
            {matches.map((m) => (
              <tr key={m.id}>
                <td className="mono">{m.display_name}</td>
                <td>{m.family_name}</td>
                <td>{m.response_count}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!matches.length && <p className="hint">库中没有匹配的型号。</p>}
      </section>
    </div>
  )
}
export function Preferences() {
  const { settings, change, go } = useLab()
  const [license, setLicense] = useState(false)
  const [storage, setStorage] = useState<{
    directory: string
    portable: boolean
    overlay_compat: boolean
  }>()
  useEffect(() => {
    void rpc<{ directory: string; portable: boolean; overlay_compat: boolean }>('storage_info')
      .then(setStorage)
      .catch(() => {})
  }, [])
  return (
    <div className="stack">
      <section className="panel stack">
        <h3>外观</h3>
        <div className="tabs">
          {(
            [
              ['light', '浅色', Sun],
              ['dark', '深色', Moon],
              ['system', '跟随系统', Monitor],
            ] as const
          ).map(([v, label, Icon]) => (
            <button key={v} aria-pressed={settings.theme === v} onClick={() => change({ theme: v })}>
              <Icon />
              {label}
            </button>
          ))}
        </div>
      </section>
      <section className="panel stack">
        <h3>
          <Database />
          参考库更新
        </h3>
        <div className="setting">
          <div>
            <b>启动时检查</b>
            <p className="hint">默认离线。启用后，距离上次成功检查超过 24 小时才会在启动时联网。</p>
          </div>
          <select
            aria-label="自动更新"
            value={settings.automatic}
            onChange={(e) => change({ automatic: e.target.value as Settings['automatic'] })}
          >
            <option value="off">仅手动更新</option>
            <option value="check">只检查并提示</option>
            <option value="install">检查并安装兼容版本</option>
          </select>
        </div>
        <div className="setting">
          <div>
            <b>下载源</b>
            <p className="hint">更新只请求公开清单与数据分片，不发送检测记录和密钥。</p>
          </div>
          <select
            aria-label="下载源"
            value={settings.mirror ? 'mirror' : 'main'}
            onChange={(e) => change({ mirror: e.target.value === 'mirror' })}
          >
            <option value="main">Dubias 官方主站</option>
            <option value="mirror">JSDMirror 镜像</option>
          </select>
        </div>
        <button className="link" onClick={() => go('bank')}>
          查看参考库与本地版本 →
        </button>
      </section>
      <section className="panel stack">
        <h3>
          <ShieldCheck />
          数据与隐私
        </h3>
        <div className="setting">
          <div>
            <b>自动保存检测历史</b>
            <p className="hint">
              记录保存在本机 SQLite 中，包含提示词和回答原文。关闭后不会影响旧记录或主动导入的作品。
            </p>
          </div>
          <button
            className="switch"
            role="switch"
            aria-label="自动保存检测历史"
            aria-checked={settings.history}
            onClick={() => change({ history: !settings.history })}
          >
            <i />
          </button>
        </div>
        {storage?.overlay_compat && (
          <div className="setting">
            <div>
              <b>Windows 窗口兼容模式已开启</b>
              <p className="hint">
                检测到 GamePP 组件。为避免叠加层导致窗口崩溃，Pelican Lab 主进程仅加载微软签名的
                DLL。其他程序和系统设置不受影响。
              </p>
            </div>
          </div>
        )}
        {storage && (
          <div className="setting">
            <div>
              <b>{storage.portable ? '便携模式' : '当前用户模式'} · 数据目录</b>
              <p className="hint mono wrapText">{storage.directory}</p>
            </div>
            <Copy value={storage.directory} label="复制目录" compact />
          </div>
        )}
        <p className="hint">
          API Key
          默认仅本次运行可用。选择记住后，密钥由系统凭据库保存。导出、复制或分享记录前，请自行核对其中的敏感信息。
        </p>
      </section>
      <section className="panel">
        <div className="between">
          <div>
            <h3>
              Pelican Lab <span className="subtle">0.1.3</span>
            </h3>
            <p className="hint">内置三份 SVG 参考作品 · 基于 Dubias 和 Candy Eval</p>
          </div>
          <button onClick={() => setLicense(true)}>
            <BookOpen />
            开源声明
          </button>
        </div>
      </section>
      {license && (
        <Modal title="开源声明" close={() => setLicense(false)} wide>
          <h3>Dubias · Ikaleio/dubias</h3>
          <pre>{dubias}</pre>
          <h3>Candy Eval · haowang02/cpa-plugin-codex-candy-eval</h3>
          <pre>{candy}</pre>
          <h3>Lucide</h3>
          <pre>{lucide}</pre>
          <h3>React / React DOM / Scheduler</h3>
          <pre>{reactLicense}</pre>
          <h3>Tauri</h3>
          <pre>{tauriLicense}</pre>
        </Modal>
      )}
    </div>
  )
}
