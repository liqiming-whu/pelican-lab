// @vitest-environment jsdom
import { expect, it, describe } from 'vitest'
import { parseSvg } from '../src/svg'
import coast from '../src/assets/pelican-coast-gpt6.3astra.svg?raw'
import harbor from '../src/assets/pelican-harbor-gemini4neon.svg?raw'
import sunset from '../src/assets/pelican-bicycle-deepseekv4.1flash-1214.svg?raw'
import { topics, reviewText } from '../src/prompts'
import { percent, grade, candyEntry } from '../src/data'
describe('本地 SVG 基准', () => {
  it.each([
    [coast, '0 0 1200 900', 116],
    [harbor, '0 0 1200 680', 74],
    [sunset, '0 0 1200 720', 55],
  ] as const)('验证画幅和原始动画数量 %#', (code, view, count) => {
    const result = parseSvg(code)
    expect(result.root.getAttribute('viewBox')).toBe(view)
    expect(result.root.querySelectorAll('animate,animateMotion,animateTransform')).toHaveLength(count)
    expect(result.code).toBe(code.trim())
  })
  it('提取带代码围栏的 SVG，保留同页引用与 CSS 动画', () => {
    const sh = String.fromCharCode(96).repeat(3)
    const s =
      '请看\n' +
      sh +
      'svg\n<svg><style>@keyframes a{to{opacity:0}} .a{animation:a 2s infinite}</style><use href="#shape"/></svg>\n' +
      sh
    expect(parseSvg(s).code).toContain('xmlns=')
  })
  it.each([
    '<svg><image href="https://example.test/o"/></svg>',
    '<svg><use href="http://example.test/#s"/></svg>',
    '<svg onload="alert(1)"></svg>',
    '<svg><animate attributeName="href" to="https://example.test"/></svg>',
    '<svg><style>path {fill:url(https://example.test)}</style></svg>',
    '<svg><foreignObject><div/></foreignObject></svg>',
    '<svg><script>1</script></svg>',
    '<svg><style>@import "file:///unsafe"</style></svg>',
    '<!DOCTYPE svg><svg></svg>',
    '<svg><path>',
    '<svg><path></svg>',
  ])('拒绝危险或不完整的图形 %#', (input) => expect(() => parseSvg(input)).toThrow())
  it('拒绝通过动画给链接重新赋值', () => {
    expect(() =>
      parseSvg('<svg><set attributeName="xlink:href" to="https://example.org"/></svg>'),
    ).toThrow()
  })
  it('匿名评价和题库', () => {
    const t = reviewText(
      [
        { id: 'example', name: 'SECRET', label: 'HIDE', svg: coast },
        { id: 'harbor', name: 'Gemini 4 Neon', label: '金湾满载', svg: harbor },
      ],
      true,
    )
    expect(t).not.toContain('SECRET')
    expect(t).not.toContain('Ada(ChatGPT)')
    expect(t).not.toContain('海风正好')
    expect(t).not.toContain('Gemini 4 Neon')
    expect(t).not.toContain('金湾满载')
    expect(t).toContain('作品 A')
    expect(t).toContain('作品 B')
    expect(topics).toHaveLength(8)
  })
})
it('不把极端库内概率近似成绝对判断', () => {
  expect(percent(0.99999999)).toBe('>99.9%')
  expect(percent(1e-8)).toBe('<0.1%')
  expect(percent(1)).toBe('100.0%')
  expect(percent(null)).toBe('—')
})
describe('糖果题', () => {
  it('与 Candy Eval 数字边界规则一致', () => {
    expect(grade('最少是**21**个')).toBe(true)
    expect(grade('21')).toBe(true)
    expect(grade('12021，212，321')).toBe(false)
    expect(grade('21 并不是我的答案')).toBe(true)
    const r = candyEntry(
      [
        { prompt: '', text: '21' },
        { prompt: '', text: '', error: 'HTTP 429' },
      ],
      'test',
    )
    expect(r.meta.hits).toBe(1)
    expect(r.meta.failed).toBe(1)
  })
})
