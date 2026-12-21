import { useState } from 'react'
import { Cable, Eye, EyeOff, KeyRound, Pencil, Plus, Radio, ShieldCheck, Trash2 } from 'lucide-react'
import {
  apis,
  describe,
  duration,
  rpc,
  toEndpoints,
  type Endpoint,
  type Api,
  type Site,
  type Target,
} from './data'
import { Confirm, Empty, ErrorText, Modal, Spinner, useLab, useRun } from './ui'

const newTarget = (): Target => ({ model: '', effort: '' })
const newSite = (): Site => ({
  id: '',
  name: '',
  api: 'responses',
  base_url: '',
  models: [newTarget()],
  ready: false,
  remember: false,
  limit: null,
  stream: true,
})

export function SiteDialog({ site, close }: { site?: Site; close: () => void }) {
  const { toast, refreshSites, setPreferred } = useLab()
  const [form, set] = useState<Site>(site || newSite)
  const [key, setKey] = useState('')
  const [visible, show] = useState(false)
  const [busy, busySet] = useState(false)
  const [error, report] = useState('')
  const patch = (v: Partial<Site>) => set((s) => ({ ...s, ...v }))
  const update = (i: number, v: Partial<Target>) =>
    patch({ models: form.models.map((t, n) => (i === n ? { ...t, ...v } : t)) })
  const changed =
    site && (site.base_url !== form.base_url.trim().replace(/\/+$/, '') || site.api !== form.api)
  async function submit() {
    if (busy) return
    busySet(true)
    report('')
    try {
      if (new Set(form.models.map((m) => m.model.trim() + '|' + m.effort)).size < form.models.length)
        throw new Error('存在重复的模型与推理强度组合')
      const saved = await rpc<Site>('save_site', { site: form, key: key || null })
      setKey('')
      setPreferred(saved.id + '-0')
      await refreshSites()
      toast(saved.remember ? '已保存到系统凭据库' : '连接已保存，密钥仅在本次会话有效')
      close()
    } catch (e) {
      report(describe(e))
    } finally {
      busySet(false)
    }
  }
  return (
    <Modal
      title={site ? '编辑连接' : '新建连接'}
      wide
      close={() => {
        if (!busy) close()
      }}
    >
      <form
        className="stack"
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div className="two">
          <label className="label">
            连接名称
            <input
              required
              autoFocus
              maxLength={46}
              placeholder="例如 我的中转站"
              value={form.name}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </label>
          <label className="label">
            接口类型
            <select value={form.api} onChange={(e) => patch({ api: e.target.value as Api })}>
              {Object.entries(apis).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="label">
          Base URL
          <input
            required
            type="url"
            spellCheck={false}
            placeholder={form.api === 'gemini' ? 'https://example.com/v1beta' : 'https://example.com/v1'}
            value={form.base_url}
            onChange={(e) => patch({ base_url: e.target.value })}
          />
        </label>
        <span className="hint">
          支持 API 根地址或完整接口地址。远程连接使用 HTTPS，本机回环地址可以用 HTTP。
        </span>
        <label className="label">
          API Key
          <div className="password">
            <input
              required={!form.ready || !!changed}
              type={visible ? 'text' : 'password'}
              autoComplete="new-password"
              spellCheck={false}
              placeholder={form.ready && !changed ? '留空继续使用已有密钥' : '输入此站点的密钥'}
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
            <button
              type="button"
              className="icon ghost"
              aria-label={visible ? '隐藏密钥' : '显示密钥'}
              onClick={() => show(!visible)}
            >
              {visible ? <EyeOff /> : <Eye />}
            </button>
          </div>
        </label>
        {changed && <span className="hint warn">地址或协议已变动，请重新输入密钥。</span>}
        <label className="check">
          <input
            type="checkbox"
            checked={form.remember}
            onChange={(e) => patch({ remember: e.target.checked })}
          />
          记住密钥，保存到系统凭据库
        </label>
        <div className="line" />
        <div className="between">
          <b>模型与推理强度</b>
          <button
            type="button"
            className="link"
            onClick={() => patch({ models: [...form.models, newTarget()] })}
          >
            <Plus />
            添加模型
          </button>
        </div>
        {form.models.map((m, i) => (
          <div className="modelInput" key={i}>
            <input
              required
              aria-label={'模型 ID ' + (i + 1)}
              list="refModels"
              placeholder="填入上游实际模型 ID"
              value={m.model}
              maxLength={220}
              onChange={(e) => update(i, { model: e.target.value })}
            />
            <select
              aria-label={'推理强度 ' + (i + 1)}
              value={m.effort}
              onChange={(e) => update(i, { effort: e.target.value })}
            >
              <option value="">默认强度</option>
              {['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            <button
              type="button"
              className="icon ghost"
              aria-label="移除模型"
              disabled={form.models.length < 2}
              onClick={() => patch({ models: form.models.filter((_, n) => n !== i) })}
            >
              <Trash2 />
            </button>
          </div>
        ))}
        <div className="two">
          <label className="label">
            输出上限（tokens）
            <input
              min={1}
              max={131072}
              type="number"
              placeholder={form.api === 'messages' ? '默认 8192' : '沿用上游默认'}
              value={form.limit ?? ''}
              onChange={(e) => patch({ limit: e.target.value ? +e.target.value : null })}
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={form.stream}
              onChange={(e) => patch({ stream: e.target.checked })}
            />
            流式响应（SSE）
          </label>
        </div>
        <ErrorText value={error} />
        <div className="between">
          <span className="hint">保存时不会发送检测请求</span>
          <div className="cluster">
            <button type="button" disabled={busy} onClick={close}>
              取消
            </button>
            <button className="primary" type="submit" disabled={busy}>
              {busy ? <Spinner /> : <ShieldCheck />}保存连接
            </button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
export function SitesPage() {
  const { sites, edit, refreshSites, running, toast } = useLab()
  const [remove, setRemove] = useState<Site>()
  const [results, setResults] = useState<Record<string, string>>({})
  const { run, busy, button } = useRun('ping')
  async function check(t: Endpoint) {
    setResults((prev) => ({ ...prev, [t.id]: '' }))
    await run([t], [{ prompt: 'Reply with just OK.' }], async (_, samples) => {
      const s = samples[0]
      setResults((prev) => ({
        ...prev,
        [t.id]: s.error || '连接成功 · ' + duration(s.elapsed) + ' · ' + s.text.slice(0, 50),
      }))
    })
  }
  return (
    <div className="stack">
      <div className="between">
        <p className="hint">
          一组连接可复用多个模型。测试连接会向所选模型发送一次简短请求，可能产生费用。
        </p>
        <button className="primary" disabled={!!running} onClick={() => edit()}>
          <Plus />
          新建连接
        </button>
      </div>
      {busy && button('', () => {}, 1)}
      {!sites.length && (
        <div className="panel">
          <Empty icon={<Cable />}>
            <h3>还没有连接</h3>
            <p>手动检测无需密钥。要直连中转站，请添加地址和模型。</p>
            <button className="primary" onClick={() => edit()}>
              <Plus />
              添加第一个连接
            </button>
          </Empty>
        </div>
      )}
      {sites.map((site) => (
        <section key={site.id} className="panel stack">
          <div className="between">
            <div className="cluster">
              <span className="miniIcon fp">
                <Cable />
              </span>
              <div>
                <h3>{site.name}</h3>
                <span className="hint">
                  {apis[site.api]} · {site.stream ? '流式' : '非流式'} ·{' '}
                  {site.limit ? site.limit + ' tokens' : '默认上限'}
                </span>
              </div>
            </div>
            <div className="cluster">
              <span className={'pill ' + (!site.ready ? 'warn' : '')}>
                <KeyRound />
                {!site.ready ? '需要输入 Key' : site.remember ? '系统凭据' : '仅本次会话'}
              </span>
              <button className="minor" disabled={!!running} onClick={() => edit(site)}>
                <Pencil />
                {site.ready ? '编辑' : '输入 Key'}
              </button>
              <button
                className="icon ghost"
                title="删除连接"
                disabled={!!running}
                onClick={() => setRemove(site)}
              >
                <Trash2 />
              </button>
            </div>
          </div>
          <span className="mono hint truncate">{site.base_url}</span>
          {toEndpoints([site]).map((t) => (
            <div key={t.id} className="targetLine">
              <div className="grow truncate">
                <b>{t.model}</b> <span className="hint">{t.effort || '默认强度'}</span>
                {results[t.id] && (
                  <div className={results[t.id].startsWith('连接成功') ? 'positive' : 'negative'}>
                    {results[t.id]}
                  </div>
                )}
              </div>
              <button
                className="minor"
                disabled={!!running || !site.ready}
                onClick={() => void check(t)}
              >
                <Radio />
                测试连接
              </button>
            </div>
          ))}
        </section>
      ))}
      {remove && (
        <Confirm
          title={'删除连接「' + remove.name + '」？'}
          body="将移除此连接的所有模型配置和保存的密钥。既有检测记录会保留。"
          close={() => setRemove(undefined)}
          yes={async () => {
            try {
              await rpc('delete_site', { id: remove.id })
              await refreshSites()
              setRemove(undefined)
              toast('已删除连接')
            } catch (e) {
              toast(describe(e), true)
            }
          }}
        />
      )}
    </div>
  )
}
