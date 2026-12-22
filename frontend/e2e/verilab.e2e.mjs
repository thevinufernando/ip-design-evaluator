/**
 * VeriLab end-to-end browser test (playwright-core + the installed Microsoft Edge, no browser download).
 *
 *   npm run e2e                      every section of every block (no hardware needed)
 *   $env:E2E_LIVE="1"; npm run e2e   + live runs: board, Questa and Nios V for each block, and a race
 *
 * Env: VERILAB_URL (default http://127.0.0.1:8000, the running app: .\start.ps1 -Prod, or -Mock for emulated
 * board / Nios runs), E2E_LIVE=1, E2E_OUT (screenshots, default <repo>/runtime/e2e), E2E_HEADED=1.
 * Exit code 1 when a check fails; every check is printed.
 */
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const URL = process.env.VERILAB_URL ?? 'http://127.0.0.1:8000'
const LIVE = !!process.env.E2E_LIVE
const OUT = process.env.E2E_OUT ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../runtime/e2e')
mkdirSync(OUT, { recursive: true })

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail })
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const browser = await chromium.launch({ channel: 'msedge', headless: !process.env.E2E_HEADED })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
const go = async (id) => { await page.evaluate((x) => document.getElementById(x).scrollIntoView(), id); await page.waitForTimeout(900) }
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` })

const health = await (await fetch(`${URL}/api/health`)).json().catch(() => null)
check('backend reachable', health?.app === 'VeriLab', URL)
const env = await (await fetch(`${URL}/api/env`)).json()
const mock = !!env.mock_board
console.log(`mode: ${mock ? 'MOCK board' : 'real board'}${LIVE ? ', live runs' : ''}`)

for (const block of ['multiplier', 'divider', 'matrix']) {
  await page.goto(`${URL}/?block=${block}`)
  await page.waitForSelector('text=Board checks', { timeout: 30000 })
  await page.waitForTimeout(1200)
  // overview
  check(`${block}: overview tiles`, (await page.locator('#overview').getByText(/^(Designs|Simulations|Board checks|Software checks|Errors)$/).count()) === 5)
  await shot(`${block}-overview`)
  // live lab: every target plans
  await go('live')
  const live = page.locator('#live')
  for (const [t, re] of [['FPGA board', /Will run on/], ['Simulator', /Will simulate/], ['Nios V', /Will run/]]) {
    await live.getByRole('button', { name: t, exact: true }).click()
    await page.waitForTimeout(1500)
    check(`${block}: live plan on ${t}`, (await live.getByText(re).count()) > 0)
  }
  if (LIVE) {
    for (const [t, run, badge] of [['FPGA board', 'Run on board', /(LIVE|MOCK) · BOARD/], ['Simulator', 'Simulate', 'LIVE · QUESTA'], ['Nios V', 'Run on Nios V', /(LIVE|MOCK) · NIOS V/]]) {
      await live.getByRole('button', { name: t, exact: true }).click()
      await page.waitForTimeout(1500)
      await live.getByRole('button', { name: run, exact: true }).click()
      let ok = false
      try {
        await live.getByText(badge).first().waitFor({ timeout: 240000 })
        await page.waitForTimeout(800)
        ok = (await live.getByText(/match(es)? the exact|every element matches/i).count()) > 0
      } catch { /* reported below */ }
      check(`${block}: live run on ${t}`, ok)
      await live.screenshot({ path: `${OUT}/${block}-live-${t.replace(/\W+/g, '-').toLowerCase()}.png` })
    }
  }
  // compare
  await go('compare')
  const cmp = page.locator('#compare')
  await page.waitForTimeout(1200)
  check(`${block}: race can start`, await cmp.getByRole('button', { name: 'Start race' }).isEnabled())
  if (LIVE && block === 'matrix') {
    await cmp.getByRole('button', { name: 'Start race' }).click()
    let ok = false
    try { await cmp.getByText('Fastest:').waitFor({ timeout: 300000 }); ok = true } catch { /* reported */ }
    check(`${block}: race finished`, ok)
    await cmp.screenshot({ path: `${OUT}/${block}-race.png` })
  }
  // explorer: every design opens with its model and story
  await go('explorer')
  const ex = page.locator('#explorer')
  const names = await ex.locator('nav[aria-label="Designs"] button').allInnerTexts()
  const bad = []
  for (const n of names) {
    await ex.locator('nav[aria-label="Designs"] button', { hasText: n }).first().click()
    await page.waitForTimeout(1100)
    const sw = /Software/.test(n)
    const model = sw ? await ex.getByText(/Run it live in the Live Lab/).count() : await ex.getByRole('button', { name: 'play', exact: true }).count()
    if (!model || !(await ex.getByText('How it works', { exact: true }).count())) bad.push(n.trim())
  }
  check(`${block}: explorer, ${names.length} designs`, names.length > 0 && !bad.length, bad.join(', '))
  // analysis
  await go('analysis')
  const an = page.locator('#analysis')
  await page.waitForTimeout(1500)
  const tables = await an.getByRole('button', { name: /Table/ }).count()
  await an.getByRole('button', { name: /Table/ }).first().click()
  check(`${block}: analysis charts with table views`, tables >= 8 && (await an.locator('table').count()) > 0, `${tables} charts`)
  await shot(`${block}-analysis`)
  // reports
  await go('reports')
  const rp = page.locator('#reports')
  await page.waitForTimeout(1800)
  const reports = await rp.locator('nav[aria-label="Reports"] button').count()
  check(`${block}: reports listed and rendered`, reports >= 5 && (await rp.locator('.report-doc h2').count()) > 3, `${reports} entries`)
  await rp.getByRole('button', { name: /All figures of the block/ }).click()
  await page.waitForTimeout(1500)
  check(`${block}: figure gallery`, (await rp.locator('.report-scroll img').count()) > 3)
  await shot(`${block}-reports`)
  // verification
  await go('verification')
  check(`${block}: verification table`, (await page.locator('#verification').getByText('Total', { exact: true }).count()) === 1)
}

// print / PDF of a report (as the browser's print dialog would render it)
await page.goto(`${URL}/?block=multiplier`)
await page.waitForSelector('text=Board checks')
await go('reports')
await page.waitForTimeout(1500)
await page.evaluate(() => { document.body.dataset.print = 'reports' })
await page.emulateMedia({ media: 'print' })
await page.pdf({ path: `${OUT}/multiplier-report.pdf`, format: 'A4' })
check('report prints to PDF', true, `${OUT}/multiplier-report.pdf`)

check('no browser console errors', !errors.length, errors.slice(0, 3).join(' | '))
await browser.close()
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed · screenshots in ${OUT}`)
process.exit(failed.length ? 1 : 0)
