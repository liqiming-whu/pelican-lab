import { useEffect, useState } from 'react'
import {
  ArrowRight,
  Bike,
  Candy,
  ChartColumn,
  ChevronRight,
  Download,
  Fingerprint,
  History,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react'
import {
  analyze,
  describe,
  detailOf,
  duration,
  fingerprintEntry,
  kindNames,
  percent,
  rpc,
  save,
  stamp,
  when,
  type Entry,
  type Kind,
  type Row,
} from './data'
import { Confirm, Copy, Empty, ErrorText, Modal, Spinner, useLab } from './ui'
import { Result } from './Tests'
import { axes, labels, tally, answerSummary, answerRate, breakdown } from './candy'
const symbols = { fp: Fingerprint, art: Bike, candy: Candy }
function RowName({ row }: { row: Row }) {
  const Icon = symbols[row.kind]
  return (
    <div className="cluster">
      <span className={'miniIcon ' + row.kind}>
        <Icon />
      </span>
      <div className="truncate">
        <b>{row.model}</b>
        <div className="hint truncate">
          {kindNames[row.kind]} · {row.station}
          {row.effort ? ' · ' + row.effort : ''}
        </div>
      </div>
    </div>
  )
}
export function Rows({
  rows,
  select,
  toggle,
}: {
  rows: Row[]
  select?: string[]
  toggle?: (row: Row) => void
}) {
  const { open } = useLab()
  return (
    <div className="rows">
      {rows.map((row) => (
        <div className="historyRow" key={row.id}>
          {select && (
            <input
              type="checkbox"
              aria-label={'选择 ' + row.model}
              checked={select.includes(row.id)}
              onChange={() => toggle?.(row)}
            />
          )}
          <button className="recordRow" onClick={() => open(row)}>
            <RowName row={row} />
            <div className="truncate" title={row.summary}>
              {row.summary}
              {row.kind === 'candy' && (
                <div className="hint truncate">
                  {row.candy ? answerSummary(row.candy) : '旧记录未复核'}
                </div>
              )}
              {row.confidence != null && <span className="hint"> · {percent(row.confidence)}</span>}
            </div>
            <span className="hint">{duration(row.elapsed)}</span>
            <span className="hint">{when(row.at)}</span>
            <ChevronRight />
          </button>
        </div>
      ))}
    </div>
  )
}
export function RecordDialog({ row, close }: { row: Row; close: () => void }) {
  const { toast, refreshRecords, showArt, record, settings, records } = useLab()
  const [entry, setEntry] = useState<Entry>()
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [rescore, setRescore] = useState<Entry>()
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    void detailOf(row.id)
      .then((d) => setEntry({ meta: row, detail: d }))
      .catch((e) => setError(describe(e)))
  }, [row])
  async function recalc() {
    if (!entry) return
    setLoading(true)
    try {
      const { samples, strict, request } = entry.detail
      const score = await analyze(samples, !!strict)
      const next = fingerprintEntry(samples, row.model, score, !!strict)
      next.meta.origin = row.origin
      next.meta.station = row.station
      next.meta.effort = row.effort
      next.detail.request = request
      next.detail.note = '重新分析 · ' + row.id
      setRescore(next)
      await record(next)
      toast(settings.history ? '已另存为新记录，原结果保留' : '已本地重算，未写入历史')
    } catch (e) {
      setError(describe(e))
    } finally {
      setLoading(false)
    }
  }
  return (
    <Modal
      title={kindNames[row.kind] + ' · ' + new Date(row.at).toLocaleString('zh-CN')}
      close={close}
      wide
    >
      <div className="stack">
        <ErrorText value={error} />
        {!entry && !error && <Spinner />}
        {entry && (
          <>
            {row.kind === 'art' && (
              <div className="stack">
                <h3>
                  <Bike />
                  {row.summary}
                </h3>
                {entry.detail.svg && (
                  <div className="wrap">
                    <button
                      className="primary"
                      onClick={() => {
                        close()
                        showArt([row.id])
                      }}
                    >
                      与基准对照
                      <ArrowRight />
                    </button>
                    <Copy value={entry.detail.svg} label="复制 SVG" />
                    <button onClick={() => void save(row.model + '.svg', entry.detail.svg!, toast)}>
                      <Download />
                      导出 SVG
                    </button>
                  </div>
                )}
              </div>
            )}

            <Result entry={entry} />
            {row.kind === 'fp' && !rescore && (
              <button className="minor" disabled={loading} onClick={() => void recalc()}>
                {loading ? <Spinner /> : <RefreshCw />}用当前参考库重新分析
              </button>
            )}
            {rescore && (
              <div className="softBox stack">
                <b>重算结果</b>
                <Result entry={rescore} />
              </div>
            )}
            <div className="line" />
            <div className="between">
              <button className="dangerText ghost" onClick={() => setDeleting(true)}>
                <Trash2 />
                删除记录
              </button>
              <button
                onClick={() =>
                  void save(
                    'Pelican-' + row.model + '-' + row.at + '.json',
                    JSON.stringify(
                      { ...entry, meta: records.find((r) => r.id === row.id) ?? row },
                      null,
                      2,
                    ),
                    toast,
                  )
                }
              >
                <Download />
                导出完整记录
              </button>
            </div>
          </>
        )}
      </div>
      {deleting && (
        <Confirm
          title="永久删除这条记录？"
          body={
            row.kind === 'art'
              ? '对应的本地作品也将移出作品库。外部 SVG 原文件不受影响。'
              : '删除后无法恢复本次测试的原始回答。'
          }
          close={() => setDeleting(false)}
          yes={async () => {
            try {
              await rpc('delete_record', { id: row.id })
              await refreshRecords()
              close()
              toast('已删除记录')
            } catch (e) {
              toast(describe(e), true)
            }
          }}
        />
      )}
    </Modal>
  )
}
const csv = (rows: Row[]) => {
  const cell = (x: unknown) => {
    let s = String(x ?? '')
    if (/^\s*[=+\-@]/.test(s)) s = "'" + s
    return '"' + s.replaceAll('"', '""') + '"'
  }
  const data = [
    [
      '时间',
      '测试',
      '来源',
      '连接',
      '声明模型',
      '推理强度',
      '结果',
      '库内置信度',
      '请求或回答数',
      '失败数',
      '命中次数',
      '耗时 (ms)',
      '参考库版本',
      '最终答案正确率',
      ...axes.flatMap((a) => {
        const [name, pass, fail] = labels[a]
        return [pass, fail, '待复核'].map((x) => name + x + '数')
      }),
    ],
    ...rows.map((r) => [
      new Date(r.at).toISOString(),
      kindNames[r.kind],
      r.origin,
      r.station,
      r.model,
      r.effort,
      r.summary,
      r.confidence,
      r.attempts,
      r.failed,
      r.hits,
      r.elapsed,
      r.version,
      answerRate(r.candy),
      ...axes.flatMap<number | undefined>((a) => {
        if (!r.candy) return [undefined, undefined, undefined]
        const { pass, fail, review } = tally(r.candy, a)
        return [pass, fail, review]
      }),
    ]),
  ]
  return '\uFEFF' + data.map((r) => r.map(cell).join(',')).join('\r\n')
}
function Compare({ rows, close }: { rows: Row[]; close: () => void }) {
  const { showArt } = useLab()
  return (
    <Modal title="记录对照" close={close} large>
      <div className="stack">
        <div className="scrollX">
          <table className="comparison">
            <thead>
              <tr>
                <th>指标</th>
                {rows.map((r) => (
                  <th key={r.id}>{r.model}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ['时间', (r) => when(r.at)],
                  ['项目', (r) => kindNames[r.kind]],
                  ['连接', (r) => r.station],
                  ['推理强度', (r) => r.effort || '默认 / 未知'],
                  ['检测结果', (r) => r.summary],
                  ['库内置信度', (r) => percent(r.confidence)],
                  ['参考库日期', (r) => (r.version ? stamp(r.version) : '—')],
                  ['成功接收', (r) => r.attempts - r.failed + ' / ' + r.attempts],
                  [
                    '糖果命中率',
                    (r) =>
                      r.hits != null && r.attempts > r.failed
                        ? percent(r.hits / (r.attempts - r.failed))
                        : '—',
                  ],
                  ['最终答案正确率', (r) => percent(answerRate(r.candy))],
                  ...(rows.some((r) => r.kind === 'candy') ? axes : []).map((axis) => [
                    labels[axis][0],
                    (r: Row) =>
                      r.kind !== 'candy'
                        ? '—'
                        : r.candy
                          ? breakdown(r.candy, axis)
                          : '旧记录未复核',
                  ]),
                  ['总耗时', (r) => duration(r.elapsed)],
                ] as [string, (r: Row) => string][]
              ).map(([k, f]) => (
                <tr key={k}>
                  <td>{k}</td>
                  {rows.map((r) => (
                    <td key={r.id}>{f(r)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.every((r) => r.kind === 'art' && !r.failed) && rows.length <= 3 ? (
          <button
            className="primary"
            onClick={() => {
              close()
              showArt(rows.map((r) => r.id))
            }}
          >
            <Bike />
            同步播放
          </button>
        ) : (
          <p className="hint">
            跨版本、不同采样条件的检测仅供参考。候选排名无法证明请求实际使用的模型身份。
          </p>
        )}
      </div>
    </Modal>
  )
}
export function HistoryPage() {
  const { records, toast, go } = useLab()
  const [filter, setFilter] = useState('')
  const [search, setSearch] = useState('')
  const [ids, setIds] = useState<string[]>([])
  const [compare, setCompare] = useState(false)
  const [limit, setLimit] = useState(40)
  const selected = records.filter((r) => ids.includes(r.id))
  const rows = records.filter(
    (r) =>
      (!filter || filter === r.kind) &&
      [r.model, r.station, r.summary, r.effort]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase().trim()),
  )
  function toggle(r: Row) {
    if (ids.includes(r.id)) setIds(ids.filter((id) => id !== r.id))
    else if (selected.length >= 4) toast('最多选择 4 条记录进行对照', true)
    else setIds([...ids, r.id])
  }
  return (
    <div className="panel stack">
      <div className="between wrap">
        <div className="cluster">
          <select
            aria-label="检测类型"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value)
              setIds([])
            }}
          >
            <option value="">全部项目</option>
            {(Object.keys(kindNames) as Kind[]).map((k) => (
              <option key={k} value={k}>
                {kindNames[k]}
              </option>
            ))}
          </select>
          <label className="search">
            <Search />
            <input
              type="search"
              placeholder="模型、连接或结果"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setIds([])
              }}
            />
          </label>
        </div>
        <div className="cluster">
          <button
            disabled={!rows.length}
            onClick={() =>
              void save('Pelican-History.csv', csv(selected.length ? selected : rows), toast)
            }
          >
            <Download />
            导出{selected.length ? '所选' : ''} CSV
          </button>
          <button className="primary" disabled={selected.length < 2} onClick={() => setCompare(true)}>
            <ChartColumn />
            对照 {selected.length || ''}
          </button>
        </div>
      </div>
      {rows.length ? (
        <>
          <div className="hint">共 {rows.length} 条 · 选择 2–4 条对照，选择 2–3 份动画可同步播放。</div>
          <Rows rows={rows.slice(0, limit)} select={ids} toggle={toggle} />
          {rows.length > limit && <button onClick={() => setLimit(limit + 40)}>加载更多</button>}
        </>
      ) : (
        <Empty icon={<History />}>
          <h3>{records.length ? '没有匹配的记录' : '暂无检测记录'}</h3>
          {!records.length && (
            <button className="link" onClick={() => go('fp', 'manual')}>
              开始一次指纹检测
              <ArrowRight />
            </button>
          )}
        </Empty>
      )}
      {compare && <Compare rows={selected} close={() => setCompare(false)} />}
    </div>
  )
}
