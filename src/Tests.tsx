import { useEffect, useState } from 'react'
import {
  Candy,
  CheckCircle2,
  Dices,
  Fingerprint,
  ListChecks,
  Play,
  RefreshCw,
  ShieldCheck,
  ChartNoAxesColumn,
  ChevronDown,
} from 'lucide-react'
import {
  analyze,
  candyEntry,
  compareName,
  describe,
  fingerprintEntry,
  grade,
  percent,
  reason,
  rpc,
  stamp,
  type Challenge,
  type Entry,
  type Sample,
  type Scored,
} from './data'
import {
  Confirm,
  Copy,
  ErrorText,
  ModeSwitch,
  ModelInput,
  Samples,
  Spinner,
  useLab,
  useRun,
  useSelection,
} from './ui'
import { axes, labels, verdict, answerRate, answerSummary, type Axis, type Verdict } from './candy'
import candy from './assets/candy.txt?raw'

export function FingerprintResult({ score, model }: { score: Scored; model: string }) {
  const { analysis: a, parsed, version } = score
  const [limit, setLimit] = useState(5)
  const accepted = parsed.flatMap((n, i) => (a.diagnostics[i]?.accepted ? n : []))
  const [tail, setTail] = useState(false)
  const bins = Array.from({ length: tail ? 10 : 15 }, () => 0)
  for (const n of accepted) bins[tail ? n % 10 : Math.floor((n - 1) / 24)]++
  const max = Math.max(1, ...bins)
  const note = compareName(model, score)
  return (
    <div className="stack">
      <div className="verdict">
        <div className="between">
          <div className="eyebrow">{a.results.length ? '最接近的参考模型' : '本次未排名'}</div>
          <span className="pill">{a.used_outputs} / 3 组有效</span>
        </div>
        <h2>{reason(score)}</h2>
        {note && <p>{note}</p>}
        {a.decision === 'partial' && <p>当前仅有部分样本，补齐三组后可查看校准置信度。</p>}
        {a.decision === 'not_model' && (
          <p>序列变化与参考回答差异很大。请检查是否使用了排序、随机数工具或脚本。</p>
        )}
        {a.decision === 'unscorable' && <p>请补充符合数量要求的回答，严格模式需要三组有效样本。</p>}
      </div>
      {a.results.length > 0 && (
        <>
          <div>
            <div className="between">
              <b>候选排名</b>
              <span className="hint">{a.probability == null ? '排序分数' : '库内置信度'}</span>
            </div>
            {a.results.slice(0, limit).map((r, i) => (
              <div key={r.model} className="rank">
                <span className="rankNo">{i + 1}</span>
                <span className="truncate" title={r.display_name}>
                  {r.display_name}
                </span>
                {r.probability != null && (
                  <span className="rail">
                    <i style={{ width: r.probability * 100 + '%' }} />
                  </span>
                )}
                <strong>{r.probability == null ? r.score.toFixed(3) : percent(r.probability)}</strong>
              </div>
            ))}
            {a.results.length > 5 && (
              <button className="link" onClick={() => setLimit(limit === 5 ? a.results.length : 5)}>
                {limit === 5 ? '展开全部 ' + a.results.length + ' 个模型' : '收起排名'}
              </button>
            )}
          </div>
          <div className="hint">
            家族首选为 {a.family_prediction_name}
            。置信度仅在这版参考库内有效，未收录的模型也可能得到高分。
          </div>
        </>
      )}
      {!!accepted.length && (
        <div>
          <div className="between">
            <b>数字分布 · {accepted.length} 个</b>
            <button className="link" onClick={() => setTail(!tail)}>
              <ChartNoAxesColumn />
              {tail ? '按范围' : '按尾数'}
            </button>
          </div>
          <div className="chart">
            {bins.map((n, i) => (
              <div
                key={i}
                title={
                  (tail ? '尾数 ' + i : i * 24 + 1 + '–' + Math.min(355, i * 24 + 24)) +
                  ' · ' +
                  n +
                  ' 次'
                }
              >
                <i style={{ height: (n / max) * 92 + '%' }} />
                <span>{tail ? i : i % 2 ? '' : i * 24 + 1}</span>
              </div>
            ))}
          </div>
          <div className="hint">
            {tail ? '按末位数字计数' : '每组 24 个整数，末组截至 355'} ·
            统计通过数量检查的原始序列，长回答按目标长度截取评分。
          </div>
        </div>
      )}
      <div className="hint mono" title={version.id}>
        Dubias · {stamp(version.built_at)} · {version.id.slice(0, 12)}
      </div>
    </div>
  )
}

export function Result({ entry }: { entry: Entry }) {
  const { meta, detail } = entry
  const { samples, score, request } = detail
  return (
    <div className="stack">
      <div className="between">
        <h3 className="truncate" title={meta.model}>
          {meta.model}
        </h3>
        <span className="hint">
          {meta.station}
          {meta.effort && ' · ' + meta.effort}
        </span>
      </div>
      {detail.note && <div className="hint">{detail.note}</div>}
      {request && (
        <div className="hint">
          {request.api} · {request.stream ? '流式' : '非流式'}
          {request.limit ? ' · 限制 ' + request.limit + ' tokens' : ''}
        </div>
      )}
      {score && <FingerprintResult score={score} model={meta.model} />}
      {meta.kind === 'candy' && <CandyResult key={meta.id} entry={entry} />}
      {!!meta.failed && <ErrorText value={samples.find((x) => x.error)?.error || '部分请求失败'} />}
      <Samples items={samples} />
    </div>
  )
}
function CandyResult({ entry }: { entry: Entry }) {
  const { meta } = entry
  const { records, refreshRecords, toast } = useLab()
  const saved = records.find((r) => r.id === meta.id)
  const [local, setLocal] = useState(meta.candy)
  const [saving, setSaving] = useState(false)
  const scores = saved?.candy ?? local
  const total = meta.attempts - meta.failed
  async function mark(index: number, axis: Axis, value: Verdict | null) {
    if (!saved) {
      setLocal((old) =>
        old?.map((s, i) =>
          s && i === index ? { ...s, manual: { ...s.manual, [axis]: value } } : s,
        ),
      )
      return
    }
    setSaving(true)
    try {
      await rpc('review_candy', { id: meta.id, index, axis, verdict: value })
      await refreshRecords()
    } catch (e) {
      toast('复核更新失败 · ' + describe(e), true)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="stack slim">
      <div className={scores ? 'two' : undefined}>
        {scores && (
          <div className="verdict">
            <div className="eyebrow">最终答案正确率</div>
            <h2>{percent(answerRate(scores))}</h2>
            <p>{answerSummary(scores)}</p>
          </div>
        )}
        <div className="verdict">
          <div className="eyebrow">Candy Eval · 数字命中率</div>
          <h2>{total && meta.hits != null ? percent(meta.hits / total) : '—'}</h2>
          <p>
            {meta.hits ?? '—'} / {total} 次命中 · {meta.failed} 次请求失败
          </p>
        </div>
      </div>
      <div className="hint">
        原版只检查数字，推导、否定句和小数中的 21 也会命中。
        {scores && '答案正确率仅统计已判定的最终答案。'}
      </div>
      {!scores ? (
        <>
          <div className="hint">旧记录未复核，保留原版统计。</div>
          <div className="wrap">
            {entry.detail.samples.map((s, i) => (
              <span key={i} className="pill">
                第 {i + 1} 次 · {s.error ? '请求失败' : grade(s.text) ? '数字命中' : '未命中'}
              </span>
            ))}
          </div>
        </>
      ) : (
        total > 0 && (
          <>
            <h3>正确性复核</h3>
            <div className="hint">
              展开每次结果可人工复核。{saved ? '更改自动保存。' : '未写入历史，更改仅在本页有效。'}
            </div>
          </>
        )
      )}
      {scores?.map((s, i) =>
        s ? (
          <details key={i}>
            <summary className="wrap">
              <ChevronDown />第 {i + 1} 次 · {s.hit ? '数字命中' : '未命中'}
              {axes.map((axis) => {
                const v = verdict(s, axis)
                const [title, pass, fail] = labels[axis]
                return (
                  <span
                    key={axis}
                    className={
                      'pill ' + (v === 'pass' ? 'positive' : v === 'fail' ? 'negative' : 'warn')
                    }
                  >
                    {title}
                    {v === 'pass' ? pass : v === 'fail' ? fail : '待复核'}
                    {s.manual?.[axis] && '（人工）'}
                  </span>
                )
              })}
            </summary>
            <div className="softBox stack slim">
              <div className="hint">
                识别总数 {s.total ?? '—'} · 圆形 {s.round ?? '—'} · 五角星 {s.star ?? '—'}
                <br />
                最优方案为圆形 9 颗、五角星 12 颗。请检查证明是否排除了所有少于 21 颗的取法。
              </div>
              {axes.map((axis) => {
                const [title, pass, fail] = labels[axis]
                return (
                  <label key={axis} className="between wrap">
                    {title}
                    <select
                      aria-label={'第 ' + (i + 1) + ' 次' + title}
                      disabled={saving}
                      value={s.manual?.[axis] ?? ''}
                      onChange={(e) =>
                        void mark(i, axis, (e.target.value || null) as Verdict | null)
                      }
                    >
                      <option value="">
                        自动 ·{' '}
                        {s[axis] === 'pass' ? pass : s[axis] === 'fail' ? fail : '待人工复核'}
                      </option>
                      <option value="pass">人工 · {pass}</option>
                      <option value="fail">人工 · {fail}</option>
                      <option value="review">人工 · 待复核</option>
                    </select>
                  </label>
                )
              })}
            </div>
          </details>
        ) : (
          <span className="hint" key={i}>
            第 {i + 1} 次 · 请求失败，未评分
          </span>
        ),
      )}
    </div>
  )
}
function Results({ kind, items }: { kind: 'fp' | 'candy'; items: Entry[] }) {
  const fp = kind === 'fp'
  return (
    <div className="stack">
      {items.length ? (
        items.map((e) => (
          <section key={e.meta.id} className="panel">
            <Result entry={e} />
          </section>
        ))
      ) : (
        <section className="panel stack">
          <h3>
            <ListChecks />
            检测结果
          </h3>
          <div className="waiting">
            {fp ? <Fingerprint /> : <Candy />}
            <b>等待模型回答</b>
            <div className="hint">
              {fp
                ? '三组有效回答可以获得完整排名和库内置信度。'
                : '提交后可分别查看数字命中率、正确性复核和回答原文。'}
            </div>
          </div>
          <div className="line" />
          <b>{fp ? '如何采集有效数字' : '如何保持测试可比'}</b>
          <ol className="tips">
            {fp ? (
              <>
                <li>逐题复制，在同一个模型的三个新对话里分别发送。</li>
                <li>保持渠道与推理强度一致，关闭外部工具。</li>
                <li>粘贴完整回答，不要自行排序、增删数字。</li>
              </>
            ) : (
              <>
                <li>每次使用新对话，保留原题格式。</li>
                <li>不要向待测模型提示答案。</li>
                <li>检查最终结论，避免仅凭关键词判断。</li>
              </>
            )}
          </ol>
        </section>
      )}
    </div>
  )
}
export function FingerprintPage() {
  const { mode, record, toast, running, catalog, go } = useLab()
  const [q, setQ] = useState<Challenge[]>([])
  const [answers, setAnswers] = useState(['', '', ''])
  const [counts, setCounts] = useState([0, 0, 0])
  const [index, setIndex] = useState(0)
  const [model, setModel] = useState('')
  const [strict, setStrict] = useState(false)
  const [results, setResults] = useState<Entry[]>([])
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [pending, setPending] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [rounds, setRounds] = useState(1)
  const { picked, picker } = useSelection()
  const api = useRun('fp')
  const manual = mode === 'manual'
  async function fresh() {
    try {
      setError('')
      const questions = await rpc<Challenge[]>('challenges', { count: 3 })
      setQ(questions)
      setIndex(0)
      setAnswers(['', '', ''])
      setCounts([0, 0, 0])
      setResults([])
    } catch (e) {
      setError(describe(e))
    }
  }
  useEffect(() => {
    void fresh()
  }, [])
  useEffect(() => {
    let live = true
    const timer = setTimeout(() => {
      void Promise.all(answers.map((text) => (text ? rpc<number>('number_count', { text }) : 0)))
        .then((ns) => {
          if (live) setCounts(ns)
        })
        .catch((e) => {
          if (live) toast(describe(e), true)
        })
    }, 160)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [answers, toast])
  async function submit() {
    setPending(true)
    setError('')
    try {
      const samples: Sample[] = q
        .map((c, i) => ({ ...c, text: answers[i] }))
        .filter((s) => s.text.trim())
      const entry = fingerprintEntry(samples, model, await analyze(samples, strict), strict)
      setResults([entry])
      await record(entry)
    } catch (e) {
      setError(describe(e))
    } finally {
      setPending(false)
    }
  }
  function start() {
    setResults([])
    setError('')
    void api.run(
      picked,
      q,
      async (target, samples, round) => {
        const entry = fingerprintEntry(samples, target, await analyze(samples, strict), strict)
        if (rounds > 1) entry.detail.note = '第 ' + round + ' / ' + rounds + ' 轮'
        setResults((prev) => [entry, ...prev])
        await record(entry)
      },
      rounds,
    )
  }
  const min = (n: number) => Math.max(80, Math.ceil(n * 0.55))
  const current = q[index]
  const n = counts[index]
  const num = counts.filter((c, i) => q[i] && c >= min(q[i].expected_count)).length
  return (
    <div className="stack">
      <div className="between">
        <ModeSwitch disabled={!!running} />
        <button className="link subtle" onClick={() => go('bank')}>
          <ShieldCheck />
          Dubias · {catalog.current.count} 个参考模型
        </button>
      </div>
      <div className="split">
        <section className="panel stack fpForm">
          <div className="between">
            <h3>
              <Fingerprint />
              数字指纹
            </h3>
            <button
              className="minor"
              disabled={!!running || pending}
              onClick={() => (answers.some(Boolean) ? setConfirm(true) : void fresh())}
            >
              <Dices />
              换一组题
            </button>
          </div>
          <ErrorText value={error} />
          {manual ? (
            <ModelInput value={model} onChange={setModel} />
          ) : (
            <>
              {picker}
              <label className="between">
                <div>
                  每个模型的检测轮数<p className="hint">每轮三道题，从第二轮开始自动换题</p>
                </div>
                <select
                  aria-label="指纹轮数"
                  value={rounds}
                  disabled={api.busy}
                  onChange={(e) => setRounds(+e.target.value)}
                >
                  {[1, 2, 3, 4, 5, 10].map((n) => (
                    <option value={n} key={n}>
                      {n} 轮
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          {current && (
            <>
              <div className="rounds">
                {q.map((c, i) => (
                  <button key={c.id} aria-pressed={index === i} onClick={() => setIndex(i)}>
                    第 {i + 1} 题{' '}
                    {manual && counts[i] >= min(c.expected_count) ? (
                      <CheckCircle2 className="positive" />
                    ) : (
                      <span>{c.expected_count} 个</span>
                    )}
                  </button>
                ))}
              </div>
              <div className="softBox stack slim">
                <div className="between">
                  <b>
                    提示词 <span className="hint">· 随机语种，请原样发送</span>
                  </b>
                  <div className="cluster">
                    <button className="link" onClick={() => setExpanded(!expanded)}>
                      {expanded ? '收起' : '展开全文'}
                    </button>
                    <Copy value={current.prompt} />
                  </div>
                </div>
                <pre className={expanded ? 'prompt expandedPrompt' : 'prompt previewPrompt'} dir="auto">
                  {current.prompt}
                </pre>
              </div>
              {manual && (
                <>
                  <div className="stack slim">
                    <div className="between">
                      <label htmlFor="numbers">模型回答</label>
                      {index < 2 && answers[index] && (
                        <button className="link" onClick={() => setIndex(index + 1)}>
                          下一题 →
                        </button>
                      )}
                      <span className={'hint ' + (n >= min(current.expected_count) ? 'positive' : '')}>
                        提取 {n} / {current.expected_count} · 至少 {min(current.expected_count)} 个
                      </span>
                    </div>
                    <textarea
                      id="numbers"
                      maxLength={120000}
                      rows={4}
                      value={answers[index]}
                      placeholder="粘贴本题的完整回答，支持代码块与数字列表…"
                      onChange={(e) => {
                        const v = e.target.value
                        setAnswers((a) => a.map((s, i) => (i === index ? v : s)))
                      }}
                    />
                  </div>
                </>
              )}
              <label className="check">
                <input
                  type="checkbox"
                  checked={strict}
                  disabled={api.busy}
                  onChange={(e) => setStrict(e.target.checked)}
                />
                严格模式 · 要求三组有效回答
              </label>
              {manual ? (
                <div className="between">
                  <span className="hint">{num} / 3 组达到数量要求</span>
                  <button
                    className="primary"
                    disabled={pending || !answers.some((x) => x.trim()) || (strict && num !== 3)}
                    onClick={() => void submit()}
                  >
                    {pending ? <Spinner /> : <Play />}分析指纹
                  </button>
                </div>
              ) : (
                api.button('开始检测', start, picked.length * 3 * rounds)
              )}
            </>
          )}
        </section>
        <Results kind="fp" items={results} />
      </div>
      {confirm && (
        <Confirm
          title="要更换三道题吗？"
          body="当前未分析的回答会被清空。已保存的历史记录不受影响。"
          label="清空并换题"
          close={() => setConfirm(false)}
          yes={() => {
            setConfirm(false)
            void fresh()
          }}
        />
      )}
    </div>
  )
}

export function CandyPage() {
  const { mode, record, running } = useLab()
  const [model, setModel] = useState('')
  const [answer, setAnswer] = useState('')
  const [repeat, setRepeat] = useState(3)
  const [results, setResults] = useState<Entry[]>([])
  const api = useRun('candy')
  const { picked, picker } = useSelection()
  const manual = mode === 'manual'
  async function submit() {
    const e = candyEntry([{ prompt: candy, text: answer }], model)
    setResults([e])
    await record(e)
  }
  function start() {
    setResults([])
    void api.run(
      picked,
      Array.from({ length: repeat }, () => ({ prompt: candy })),
      async (target, samples) => {
        const item = candyEntry(samples, target)
        setResults((prev) => [...prev, item])
        await record(item)
      },
    )
  }
  return (
    <div className="stack">
      <div className="between">
        <ModeSwitch disabled={!!running} />
        <span className="hint">Candy Eval · 原版题目</span>
      </div>
      <div className="split">
        <section className="panel stack">
          <div className="between">
            <h3>
              <Candy />
              袋子里的糖果
            </h3>
            <Copy value={candy} />
          </div>
          <pre className="candyPrompt">{candy}</pre>
          {manual ? (
            <>
              <ModelInput value={model} onChange={setModel} />
              <label className="label">
                模型回答
                <textarea
                  rows={5}
                  maxLength={400000}
                  placeholder="粘贴模型的完整推理和最终答案…"
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                />
              </label>
              <div className="between">
                <button
                  className="ghost"
                  disabled={!answer}
                  onClick={() => {
                    setAnswer('')
                    setResults([])
                  }}
                >
                  <RefreshCw />
                  清空
                </button>
                <button className="primary" disabled={!answer.trim()} onClick={() => void submit()}>
                  <Play />
                  检查回答
                </button>
              </div>
            </>
          ) : (
            <>
              {picker}
              <label className="between">
                每个模型的测试次数
                <select disabled={api.busy} value={repeat} onChange={(e) => setRepeat(+e.target.value)}>
                  {Array.from({ length: 10 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1} 次
                    </option>
                  ))}
                </select>
              </label>
              {api.button('开始测试', start, repeat * picked.length)}
            </>
          )}
        </section>
        <Results kind="candy" items={results} />
      </div>
    </div>
  )
}
