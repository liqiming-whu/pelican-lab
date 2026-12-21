/* The transport fixture is only used in this isolated UI test, never bundled. */
import { chromium, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { preview } from 'vite'
import assert from 'node:assert/strict'
fs.mkdirSync('qa', { recursive: true })
const manifest = JSON.parse(fs.readFileSync('src-tauri/data/unified_bank.json', 'utf8'))
const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined),
})
const failures = []
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 828 },
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  page.setDefaultTimeout(5500)
  page.on('pageerror', (e) => failures.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') failures.push(e.text().slice(0, 200) + e.location().url)
  })
  const url = 'http://127.0.0.1:' + server.httpServer.address().port
  await page.addInitScript((bank) => {
    const sites = [],
      entries = []
    const current = {
      id: bank.files['shared_detector.bin'].sha256,
      built_at: bank.built_at,
      builtin: true,
      count: bank.models.length,
    }
    window.__TAURI_INTERNALS__ = {
      transformCallback() {
        return 1
      },
      async invoke(cmd, p) {
        if (cmd === 'catalog') return { current, models: bank.models, versions: [current] }
        if (cmd === 'check_bank') return current
        if (cmd === 'storage_info') return { portable: true, directory: 'PelicanLab-data' }
        if (cmd === 'sites') return [...sites]
        if (cmd === 'history') return entries.map((e) => e.meta)
        if (cmd === 'save_record') {
          entries.unshift(p)
          return
        }
        if (cmd === 'detail') return entries.find((e) => e.meta.id === p.id).detail
        if (cmd === 'save_site') {
          const s = { ...p.site, id: 'site1', ready: true }
          sites.push(s)
          return s
        }
        if (cmd === 'ask') return { text: 'answer 21', elapsed: 1, model: 'demo' }
        if (cmd === 'challenges')
          return [300, 311, 325].map((n, i) => ({
            id: String(i),
            prompt: '请生成 ' + n + ' 个 1 到 355 之间的整数。',
            expected_count: n,
          }))
        if (cmd === 'number_count') return p.text.split(',').length
        if (cmd === 'analyze')
          return {
            version: current,
            analysis: {
              results: [],
              prediction: '',
              prediction_name: 'Not scored',
              decision: 'unscorable',
              used_outputs: 0,
              diagnostics: [],
            },
            parsed: [],
          }
        throw new Error(cmd)
      },
    }
  }, manifest)
  await page.goto(url)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const snap = async (label) => {
    await page.waitForTimeout(160)
    await page.screenshot({ path: path.join('qa', label + '.png') })
    const overflow = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          'main,aside,.content,.panel,.cluster,.between,.dialogBody,.stageBar,.rounds,.controls',
        ),
      ]
        .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 3)
        .map((el) => el.className + ' +' + (el.scrollWidth - el.clientWidth)),
    )
    if (overflow.length) failures.push(label + ' overflow ' + overflow.join(','))
  }
  const goto = async (name) => page.locator('aside').getByRole('button', { name, exact: true }).click()
  await expect(button('手动检测')).toBeVisible()
  await snap('home')
  await goto('模型指纹')
  await snap('fp')
  await button('复制提示词').click()
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /300/)
  await button('关闭通知').click()
  await goto('鹈鹕实验室')
  await expect(page.locator('iframe')).toHaveCount(3)
  const times = async () =>
    page
      .locator('iframe')
      .evaluateAll((nodes) => nodes.map((n) => n.contentDocument.querySelector('svg')?.getCurrentTime()))
  await expect.poll(async () => (await times())[0]).toBeGreaterThan(0.05)
  await snap('player')
  await expect(page.getByRole('heading', { name: '鹈鹕实验室', exact: true })).toBeInViewport()
  await button('同步暂停').click()
  let t = await times()
  assert.ok(
    t.every((n) => n > 0 && Math.abs(n - t[0]) < 0.001),
    'clock sync',
  )
  await page.waitForTimeout(250)
  assert.deepEqual(await times(), t)
  await button('回到开头').click()
  assert.deepEqual(await times(), [0, 0, 0])
  await button('前进一步').click()
  assert.ok(Math.abs((await times())[1] - 1 / 30) < 0.001)
  await page.getByRole('slider').focus()
  await page.keyboard.press('ArrowRight')
  assert.ok(Math.abs((await times())[1] - 0.04) < 0.001)
  await button('双栏').click()
  await expect(page.locator('iframe')).toHaveCount(2)
  await button('三栏').click()
  await expect(page.locator('iframe')).toHaveCount(3)
  await button('交换前两栏').click()
  await page.getByLabel('播放速度').selectOption('0.5')
  await button('同步播放').click()
  await button('复制评价材料').click()
  await button('复制评价词与源码').click()
  const review = await page.evaluate(() => navigator.clipboard.readText())
  assert.ok(
    review.includes('作品 B') &&
      review.includes('作品 C') &&
      !review.includes('Ada(ChatGPT)') &&
      !review.includes('Gemini 4 Neon'),
  )
  await button('关闭').click()
  await button('导入 SVG').click()
  const source = page.locator('dialog textarea')
  await source.fill('<svg><script>alert(1)</script></svg>')
  await button('加入对照').click()
  await expect(page.getByRole('alert')).toContainText('不支持')
  await source.fill(
    '<svg viewBox="0 0 120 90"><style>@keyframes pulse{from{opacity:0}to{opacity:1}}circle{animation:pulse 1s infinite}</style><circle cx="60" cy="45" r="35" fill="coral"/></svg>',
  )
  await button('加入对照').click()
  await expect(page.locator('iframe')).toHaveCount(3)
  await snap('three')
  await button('恢复基准').click()
  await expect(page.locator('iframe')).toHaveCount(3)
  await button('大图对照').click()
  await page.keyboard.press('Escape')
  await button('提示词与生成').click()
  await snap('topics')
  await goto('糖果推理')
  await page.locator('textarea:visible').fill('21 个')
  await button('检查回答').click()
  await expect(page.getByText('100.0%')).toBeVisible()
  await snap('candy')
  await goto('连接管理')
  await button('新建连接').click()
  await snap('site')
  const form = page.locator('dialog')
  await form.getByPlaceholder(/我的中转站/).fill('Local')
  await form.getByPlaceholder(/example.com/).fill('http://localhost:9999')
  await form.getByPlaceholder(/输入此站点/).fill('dummy-key')
  await form.getByPlaceholder(/上游实际/).fill('demo')
  await button('保存连接').click()
  await expect(button('测试连接')).toBeVisible()
  await button('测试连接').click()
  await expect(page.getByText(/连接成功/)).toBeVisible()
  await goto('糖果推理')
  await button('API 直连').click()
  await button('开始测试').click()
  await expect(page.getByText('3 / 3 次命中', { exact: false })).toBeVisible()
  await goto('检测历史')
  await page.locator('main input[type=checkbox]:visible').first().check()
  await page.locator('main input[type=checkbox]:visible').nth(1).check()
  await button('对照 2').click()
  await expect(page.getByRole('dialog')).toContainText('糖果命中率')
  await button('关闭').click()
  await goto('模型指纹')
  await page.getByLabel('指纹轮数').selectOption('2')
  await expect(page.getByText(/将发送 6 个请求/)).toBeVisible()
  await button('开始检测').click()
  await expect(page.getByText('第 2 / 2 轮', { exact: true })).toBeVisible()
  await expect(page.locator('.verdict:visible h2').filter({ hasText: '有效样本不足' })).toHaveCount(2)
  await goto('参考库')
  await button('检查更新').click()
  await expect(page.locator('section:visible').first()).toContainText('与更新源一致')
  await snap('library')
  await goto('设置')
  await button('深色').click()
  await snap('dark')
  await page.setViewportSize({ width: 960, height: 650 })
  for (const [name, filename] of [
    ['工作台', 'home-small'],
    ['模型指纹', 'fp-small'],
    ['鹈鹕实验室', 'art-small'],
    ['参考库', 'bank-small'],
    ['设置', 'settings-small'],
    ['检测历史', 'history-small'],
  ]) {
    await goto(name)
    await snap(filename)
  }
  assert.deepEqual(failures, [])
  console.log(
    'UI checks passed · navigation, clipboard, manual / API, 2–3 SVGs, seek, archive, history, dark, 960px',
  )
} catch (e) {
  console.error(failures)
  const p = browser.contexts()[0]?.pages()[0]
  if (p) await p.screenshot({ path: 'qa/error.png' })
  throw e
} finally {
  await browser.close()
  await server.close()
}
