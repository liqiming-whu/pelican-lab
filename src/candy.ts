// Each entry corresponds to the sample at the same index. Failed calls have no score.
export const axes = ['answer', 'plan', 'proof'] as const
export type Axis = (typeof axes)[number]
export type Verdict = 'pass' | 'fail' | 'review'
export type CandyScore = Record<Axis, Verdict> & {
  hit: boolean
  total?: string
  round?: number
  star?: number
  manual?: Partial<Record<Axis, Verdict | null>>
}
export type CandyScores = (CandyScore | null)[]
export const labels = {
  answer: ['最终答案', '正确', '错误'],
  plan: ['取糖方案', '有效', '无效'],
  proof: ['最小性证明', '充分', '不充分'],
} as const

export function guarantees(round: number, star: number) {
  // A losing draw either has only watermelon in one shape, or avoids one
  // target flavour in both shapes. Exclude all four possible counterexamples.
  return (
    Number.isInteger(round) &&
    Number.isInteger(star) &&
    round <= 24 &&
    star <= 17 &&
    round > 8 &&
    star > 4 &&
    (round > 7 + 8 || star > 7 + 4) &&
    (round > 9 + 8 || star > 6 + 4)
  )
}

const count =
  /^(?:其中|分别是|分别为|即)?(?:先|再|并)?(?:取|摸|抽)?(?:出)?(?:(圆形|五角星形?)[:=]?(?:取|摸|抽)?(\d{1,3})(?:颗|个)?|(\d{1,3})(?:颗|个)?(圆形|五角星形?))(?:糖果?)?$/
function shape(part: string) {
  const m = count.exec(part)
  if (m) return { round: (m[1] ?? m[4]) === '圆形', n: Number(m[2] ?? m[3]) }
}
const conclusion =
  /^(?:(?:因此|所以|综上所述|故),?)?(?:(?:最终|正确)?(?:答案|结论|答)(?:是|为)?[:=]?)?(?:(?:最少|至少|最小值|最少数量|一共|总共|共计|合计)(?:是|为)?[:=]?)?(?:需要|需)?(?:取出|摸出|抽出|取|摸|抽)?(\d{1,8}(?:\.\d{1,16})?|二十一)(?:颗|个)?(?:糖果?)?\.?$/

// Match both shape orders, with counts before or after the shape. Only accept
// a bare plan or a plan attached to a complete answer, never a hypothetical.
function planSuffix(line: string) {
  const parts = line.replace(/\)$/, '').split(/[,、+和与及(]/)
  if (parts.length < 2) return
  const right = shape(parts.pop()!)
  if (!right) return
  const left = parts
    .pop()!
    .replace(/(圆形|五角星形?):/g, '$1')
    .replace(/^(?:取糖方案|方案|取法)(?:为|是)?:?/, '')
    .split(':')
  const first = shape(left.pop()!)
  if (!first || first.round === right.round) return
  const prefix = [...parts, left.join(':')].filter(Boolean).join(',')
  if (prefix && !conclusion.test(prefix)) return
  const counts: [number, number] = first.round ? [first.n, right.n] : [right.n, first.n]
  return { prefix, counts }
}

// Accept complete assertions only. A mention, a rejected candidate, a range or
// conflicting conclusions are not evidence of a final answer.
export function reviewCandy(text: string, hit: boolean): CandyScore {
  const score: CandyScore = { hit, answer: 'review', plan: 'review', proof: 'review' }
  const clean = text
    .normalize('NFKC')
    .trim()
    .replace(/(\d)[^\S\n]+(?=\d)/g, '$1,')
    .replace(/[^\S\n]/g, '')
    .replace(/(?<!\d)(?:\*\*|__|\x60)|(?:\*\*|__|\x60)(?!\d)/g, '')
    .replace(/[。;!]$/, '')
    .replace(/:\n+/g, ':')
  const totals = new Set<string>()
  let finalSeen = false
  let ambiguousFinal = false
  const plans = new Map<string, [number, number]>()
  for (let line of clean.split(/[。;!\n]+/)) {
    if (!line) continue
    const standalone = line === clean
    line = line.replace(/^#+/, '')
    if (
      /^(?:不对|错了|更正|纠正|(?:这个|该|上述|此)(?:答案|结论|方案)(?:是)?(?:错|不|有误))/.test(
        line,
      )
    ) {
      totals.clear()
      plans.clear()
      finalSeen = ambiguousFinal = false
    }
    const last = line.search(/,(?=最终答案|正确答案|(?:最少|至少)需要|因此|所以)/)
    if (last >= 0 && !/假设|如果|若|例如|假如/.test(line.slice(0, last)))
      line = line.slice(last + 1)
    // An explicit final answer supersedes earlier working estimates. Never fall
    // back to an estimate when the final statement itself is ambiguous.
    const final = /^(?:(?:因此|所以|故),?)?最终(?:答案|结论)/.test(line)
    if (final && !finalSeen) {
      totals.clear()
      finalSeen = true
    }
    const pair = planSuffix(line)
    if (pair) {
      plans.set(pair.counts.join(), pair.counts)
      line = pair.prefix
    }
    const m = conclusion.exec(line)
    if (!m) {
      if (final) ambiguousFinal = true
      continue
    }
    if (!standalone && !/答案|答:|结论|最少|至少|最小值|共计|总共|一共|合计|因此|所以/.test(line))
      continue
    totals.add(m[1] === '二十一' ? '21' : m[1].replace(/^0+(?=\d)/, '').replace(/\.0+$/, ''))
  }
  if (!ambiguousFinal && totals.size === 1) {
    score.total = [...totals][0]
    score.answer = score.total === '21' ? 'pass' : 'fail'
  }
  if (plans.size === 1) {
    const [[round, star]] = plans.values()
    score.round = round
    score.star = star
    score.plan =
      guarantees(round, star) && (!score.total || score.total === String(round + star))
        ? 'pass'
        : 'fail'
  }
  return score
}

export function verdict(score: CandyScore, axis: Axis) {
  return score.manual?.[axis] ?? score[axis]
}
export function tally(scores: CandyScores, axis: Axis) {
  const result = { pass: 0, fail: 0, review: 0 }
  for (const score of scores) if (score) result[verdict(score, axis)]++
  return result
}
export function answerRate(scores?: CandyScores) {
  if (!scores) return null
  const { pass, fail } = tally(scores, 'answer')
  return pass + fail ? pass / (pass + fail) : null
}
export function breakdown(scores: CandyScores, axis: Axis) {
  const { pass, fail, review } = tally(scores, axis)
  return pass + fail + review
    ? labels[axis][1] + ' ' + pass + ' · ' + labels[axis][2] + ' ' + fail + ' · 待复核 ' + review
    : '—'
}

export function answerSummary(scores: CandyScores) {
  const { pass, fail, review } = tally(scores, 'answer')
  if (!pass && !fail && !review) return '未评分'
  return '答案正确 ' + (pass + fail ? pass + ' / ' + (pass + fail) : '—') + ' · 待复核 ' + review
}
