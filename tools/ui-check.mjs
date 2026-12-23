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
      entries = [
        {
          meta: {
            id: 'old',
            kind: 'candy',
            model: '旧版样本',
            station: '手动导入',
            origin: 'manual',
            at: 1,
            effort: '',
            elapsed: 0,
            summary: '命中 21',
            attempts: 1,
            failed: 0,
            hits: 1,
          },
          detail: { samples: [{ prompt: '', text: '21' }] },
        },
      ]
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
        if (cmd === 'history') return structuredClone(entries.map((e) => e.meta))
        if (cmd === 'save_record') {
          entries.unshift(structuredClone(p))
          return
        }
        if (cmd === 'detail') return entries.find((e) => e.meta.id === p.id).detail
        if (cmd === 'review_candy') {
          const score = entries.find((e) => e.meta.id === p.id).meta.candy[p.index]
          score.manual = { ...score.manual, [p.axis]: p.verdict }
          return
        }
        if (cmd === 'save_text') {
          window.exported = p.text
          return true
        }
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
  await expect(page.getByText('100.0%', { exact: true })).toHaveCount(2)
  await snap('candy')
  await page.locator('textarea:visible').fill('考虑21颗的情况，最终答案是22颗')
  await button('检查回答').click()
  await expect(page.locator('.verdict:visible h2')).toHaveText(['0.0%', '100.0%'])
  await page.locator('textarea:visible').fill('最少21颗：10颗圆形、11颗五角星')
  await button('检查回答').click()
  await expect(page.getByText('最终答案正确', { exact: true })).toBeVisible()
  await expect(page.getByText('取糖方案无效', { exact: true })).toBeVisible()
  await page.locator('details:visible summary').filter({ hasText: '最小性证明待复核' }).click()
  await page.getByLabel('第 1 次最小性证明').selectOption('fail')
  await expect(page.getByText('最小性证明不充分（人工）', { exact: true })).toBeVisible()
  await snap('candy-review')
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
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('糖果命中率')
  await expect(dialog).toContainText('无效 1')
  await expect(dialog).toContainText('不充分 1')
  await expect(dialog).toContainText('待复核 3')
  await button('关闭').click()
  await page.getByRole('checkbox', { name: '选择 旧版样本' }).check()
  await button('对照 3').click()
  await expect(dialog).toContainText('旧记录未复核')
  await button('关闭').click()
  await button('导出所选 CSV').click()
  const csv = await page.evaluate(() => window.exported)
  const [header, api, manual, legacy] = csv
    .slice(1)
    .split('\r\n')
    .map((r) => r.slice(1, -1).split('","'))
  assert.equal(legacy[header.indexOf('命中次数')], '1')
  assert.ok(legacy.slice(13).every((cell) => cell === ''))
  assert.equal(manual[header.indexOf('最终答案正确率')], '1')
  assert.equal(api[header.indexOf('最终答案正确率')], '')
  assert.equal(manual[header.indexOf('命中次数')], '1')
  assert.equal(manual[header.indexOf('取糖方案无效数')], '1')
  assert.equal(manual[header.indexOf('最小性证明不充分数')], '1')
  assert.equal(api[header.indexOf('最终答案待复核数')], '3')
  await page.locator('.recordRow:visible').nth(1).click()
  await expect(dialog).toContainText('最小性证明不充分（人工）')
  await button('导出完整记录').click()
  const json = JSON.parse(await page.evaluate(() => window.exported))
  assert.equal(json.meta.candy[0].manual.proof, 'fail')
  assert.equal(json.meta.candy[0].proof, 'review')
  assert.equal(json.detail.samples[0].text, '最少21颗：10颗圆形、11颗五角星')
  await dialog.locator('summary').filter({ hasText: '最小性证明不充分' }).click()
  await dialog.getByLabel('第 1 次最小性证明').selectOption('')
  await expect(dialog).toContainText('最小性证明待复核')
  await button('导出完整记录').click()
  assert.equal(
    JSON.parse(await page.evaluate(() => window.exported)).meta.candy[0].manual.proof,
    null,
  )
  await button('关闭').click()
  await page.locator('.recordRow:visible').filter({ hasText: '旧版样本' }).click()
  await expect(dialog).toContainText('旧记录未复核')
  await expect(dialog).toContainText('100.0%')
  await button('关闭').click()
  await goto('模型指纹')
  await page.getByLabel('指纹轮数').selectOption('2')
  await expect(page.getByText(/将发送 6 个请求/)).toBeVisible()
  await button('开始检测').click()
  await expect(page.getByText('第 2 / 2 轮', { exact: true })).toBeVisible()
  await expect(page.locator('.verdict:visible h2').filter({ hasText: '有效样本不足' })).toHaveCount(
    2,
  )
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
    ['糖果推理', 'candy-small'],
    ['鹈鹕实验室', 'art-small'],
    ['参考库', 'bank-small'],
    ['设置', 'settings-small'],
    ['检测历史', 'history-small'],
  ]) {
    await goto(name)
    await snap(filename)
  }
  const before = await page.locator('.recordRow:visible').count()
  await goto('设置')
  await page.getByRole('switch', { name: '自动保存检测历史' }).click()
  await goto('糖果推理')
  await button('手动检测').click()
  await page.locator('textarea:visible').fill('答案是二十一颗。圆形9颗，五角星12颗。')
  await button('检查回答').click()
  await expect(page.locator('.verdict:visible h2')).toHaveText(['100.0%', '0.0%'])
  await page.locator('details:visible summary').filter({ hasText: '取糖方案有效' }).click()
  await page.getByLabel('第 1 次最小性证明').selectOption('fail')
  await expect(page.getByText('最小性证明不充分（人工）', { exact: true })).toBeVisible()
  await goto('检测历史')
  await expect(page.locator('.recordRow:visible')).toHaveCount(before)
  assert.deepEqual(failures, [])
  console.log(
    'UI checks passed · navigation, clipboard, manual / API, 2–3 SVGs, seek, archive, candy review, history, CSV / JSON, dark, 960px',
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
