import { describe, expect, it } from 'vitest'
import { candyEntry, grade } from '../src/data'
import { answerRate, guarantees, reviewCandy, tally, verdict } from '../src/candy'

describe('糖果正确性复核', () => {
  it('穷举六种糖的所有数量，对照每一组形状配额', () => {
    const losing = new Set<string>()
    let draws = 0
    for (let a = 0; a <= 7; a++)
      for (let p = 0; p <= 9; p++)
        for (let w = 0; w <= 8; w++)
          for (let b = 0; b <= 7; b++)
            for (let q = 0; q <= 6; q++)
              for (let u = 0; u <= 4; u++) {
                draws++
                if (!(a && q) && !(p && b)) losing.add([a + p + w, b + q + u].join())
              }
    expect(draws).toBe(201600)
    const winning: number[][] = []
    for (let r = 0; r <= 24; r++) {
      for (let s = 0; s <= 17; s++) {
        const ok = !losing.has([r, s].join())
        expect(guarantees(r, s), [r, s].join()).toBe(ok)
        const parsed = reviewCandy('圆形' + r + '颗，五角星' + s + '颗', false)
        expect(parsed.plan).toBe(ok ? 'pass' : 'fail')
        if (ok) winning.push([r, s])
      }
    }
    expect(winning).toHaveLength(147)
    const min = Math.min(...winning.map(([r, s]) => r + s))
    expect(min).toBe(21)
    expect(winning.filter(([r, s]) => r + s === min)).toEqual([[9, 12]])
    for (const [r, s] of [
      [25, 12],
      [9, 18],
      [9.5, 12],
      [-1, 12],
    ])
      expect(guarantees(r, s)).toBe(false)
  })

  it.each([
    ['答案是21颗', true, 'pass', 'review'],
    ['21并不是正确答案，最少需要28颗', true, 'fail', 'review'],
    ['最少21颗：10颗圆形、11颗五角星', true, 'pass', 'fail'],
    ['考虑21颗的情况，最终答案是22颗', true, 'fail', 'review'],
    ['至少需要21颗。最终答案是22颗。', true, 'fail', 'review'],
    ['至少需要21颗。最终答案是21或22颗。', true, 'review', 'review'],
    ['最终答案是21颗。最终答案是22颗。', true, 'review', 'review'],
    ['21.5颗', true, 'fail', 'review'],
    ['21 并不是我的答案', true, 'review', 'review'],
    ['若答案是21颗，试证之。', true, 'review', 'review'],
    ['答案是21。这个答案不对。', true, 'review', 'review'],
    ['答案是21，取法是9颗圆形和12颗五角星。', true, 'pass', 'pass'],
    ['答案是21或22颗', true, 'review', 'review'],
    ['答案是21颗。答案是28颗。', true, 'review', 'review'],
    ['答案是 2 1', false, 'review', 'review'],
    ['21。', true, 'pass', 'review'],
    ['2**1', false, 'review', 'review'],
    ['最终答案：\n21 颗。取法为：圆形：9颗，五角星：12颗。', true, 'pass', 'pass'],
    ['所以，最少需要21颗，其中圆形9颗，五角星形12颗。', true, 'pass', 'pass'],
    ['2*1', false, 'review', 'review'],
    ['212', false, 'fail', 'review'],
    ['最终答案：**二十一**颗。圆形9颗，五角星形12颗。', false, 'pass', 'pass'],
    ['最少是**21**个。取12个五角星和9个圆形。20颗不够。', true, 'pass', 'pass'],
    ['21颗：9颗圆形、12颗五角星', true, 'pass', 'pass'],
    ['最少取出21颗（圆形12颗，五角星9颗）', true, 'pass', 'fail'],
    ['最少22颗：9颗圆形、13颗五角星', false, 'fail', 'pass'],
    ['最少21颗：9颗圆形、13颗五角星', true, 'pass', 'fail'],
    ['圆形9颗，五角星12颗。圆形10颗，五角星11颗。', false, 'review', 'review'],
    ['答案是21颗。已证明对所有组合成立。', true, 'pass', 'review'],
    ['', false, 'review', 'review'],
  ] as const)('数字、答案、方案和证明独立判定 %#', (text, hit, answer, plan) => {
    expect(grade(text)).toBe(hit)
    expect(reviewCandy(text, grade(text))).toMatchObject({ hit, answer, plan, proof: 'review' })
  })

  it('失败不评分，人工结论可还原，保留自动判定和原文', () => {
    const samples = ['21', '21.5', '21 并不是我的答案'].map((text) => ({ text, prompt: '' }))
    const entry = candyEntry([...samples, { prompt: '', text: '21', error: 'HTTP 429' }], 'test')
    const scores = entry.meta.candy!
    expect(entry.meta).toMatchObject({ attempts: 4, failed: 1, hits: 3, summary: '3 / 3 命中' })
    expect(scores[3]).toBeNull()
    expect(answerRate(scores)).toBe(0.5)
    expect(answerRate(undefined)).toBeNull()
    expect(answerRate([null, scores[2]])).toBeNull()
    expect(tally(scores, 'answer')).toEqual({ pass: 1, fail: 1, review: 1 })
    expect(tally(scores, 'proof')).toEqual({ pass: 0, fail: 0, review: 3 })
    const first = scores[0]!
    first.manual = { proof: 'fail', answer: 'review' }
    expect(verdict(first, 'answer')).toBe('review')
    expect(first.answer).toBe('pass')
    expect(tally(scores, 'proof')).toEqual({ pass: 0, fail: 1, review: 2 })
    first.manual.answer = null
    expect(verdict(first, 'answer')).toBe('pass')
    expect(JSON.parse(JSON.stringify(entry)).detail.samples.slice(0, 3)).toEqual(samples)
    const failed = candyEntry([{ prompt: '', text: '21', error: 'HTTP 429' }], 'test')
    expect(failed.meta).toMatchObject({ candy: [null], failed: 1, hits: 0, summary: '请求失败' })
  })
})
