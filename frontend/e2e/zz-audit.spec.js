import fs from 'node:fs'
import { test } from '@playwright/test'
import { login } from './session.js'
const OUT = process.env.OUT
const report = []
const PUBLIC = ['/', '/about', '/students', '/directory', '/heritage', '/blog', '/gallery', '/events', '/alumni', '/committee', '/help', '/membership', '/login', '/register', '/forgot-password', '/nope-404']
const ADMIN = ['/admin', '/admin/students', '/admin?tab=roles', '/admin/heritage', '/admin/blog', '/admin/gallery', '/admin/activity', '/admin/contact', '/admin/blog-submissions', '/admin/events', '/admin/faq', '/admin/alumni', '/admin/places-data', '/admin/site-images', '/admin/site-texts', '/admin/manual', '/dashboard']
const WIDTHS = [360, 768, 1024, 1440]

async function scan(page, path, w, theme, shot) {
  const errs = []
  const onC = (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 200)) }
  const onE = (e) => errs.push('pageerror: ' + String(e).slice(0, 200))
  const onR = (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) errs.push(`http ${r.status()}: ${r.url().replace(/^https?:\/\/[^/]+/, '')}`) }
  page.on('console', onC); page.on('pageerror', onE); page.on('response', onR)
  await page.setViewportSize({ width: w, height: 800 })
  await page.goto(path)
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(700)
  // scroll through so lazy content loads
  await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { scrollTo(0, y); await new Promise(r => setTimeout(r, 60)) } scrollTo(0, 0) })
  await page.waitForTimeout(400)
  const info = await page.evaluate(() => {
    const W = innerWidth, out = {}
    out.scrollW = document.documentElement.scrollWidth
    const wide = []
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height) continue
      const cs = getComputedStyle(el)
      if (cs.position === 'fixed' || cs.visibility === 'hidden') continue
      if (r.right > W + 1 || r.left < -1) {
        // ignore if some ancestor clips overflow
        let p = el.parentElement, clipped = false
        while (p && p !== document.body) { const s = getComputedStyle(p); if (/(hidden|clip|auto|scroll)/.test(s.overflowX)) { const pr = p.getBoundingClientRect(); if (pr.right <= W + 1 && pr.left >= -1) { clipped = true; break } } p = p.parentElement }
        if (!clipped) wide.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0,2).join('.')} [${Math.round(r.left)},${Math.round(r.right)}]`)
      }
    }
    out.wide = [...new Set(wide)].slice(0, 6)
    out.brokenImg = [...document.images].filter(i => i.complete && i.naturalWidth === 0 && i.src && !i.closest('[hidden]')).map(i => i.src.replace(/^https?:\/\/[^/]+/, '').slice(0, 90)).slice(0, 5)
    out.noName = [...document.querySelectorAll('button, a[href]')].filter(b => { const r = b.getBoundingClientRect(); return r.width && !(b.innerText || '').trim() && !b.getAttribute('aria-label') && !b.getAttribute('title') && !b.querySelector('img[alt]:not([alt=""])') && !b.getAttribute('aria-labelledby') }).map(b => b.outerHTML.slice(0, 100)).slice(0, 4)
    // text overflowing its own box (clipped words)
    out.clipText = [...document.querySelectorAll('button, .btn, h1, h2, h3, a.chip, .chip')].filter(e => e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow !== 'visible' && getComputedStyle(e).textOverflow !== 'ellipsis').map(e => `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}: ${(e.innerText||'').slice(0,30)}`).slice(0, 4)
    return out
  })
  page.off('console', onC); page.off('pageerror', onE); page.off('response', onR)
  const bad = info.scrollW > w + 1 || info.wide.length || info.brokenImg.length || errs.length || info.noName.length || info.clipText.length
  if (bad) report.push({ path, w, theme, ...info, errs: [...new Set(errs)].slice(0, 6) })
  if (shot) await page.screenshot({ path: `${OUT}/${theme}-${w}-${path.replace(/[/?=]/g, '_') || 'home'}.png`, fullPage: true, scale: 'css' }).catch(() => {})
}

test.setTimeout(30 * 60 * 1000)
test('audit', async ({ page, browser }) => {
  const api = page.request
  const det = []
  const b = await (await api.get('/api/v1/content/blog')).json().catch(() => ({}))
  const items = (x) => x.items || x.data || x || []
  try { det.push('/blog/' + items(b)[0].slug) } catch {}
  try { const s = await (await api.get('/api/v1/students?limit=1')).json(); det.push('/students/' + s.items[0].id) } catch {}
  try { const e = await (await api.get('/api/v1/content/event')).json(); det.push('/events/' + items(e)[0].slug) } catch {}
  try { const h = await (await api.get('/api/v1/content/heritage')).json(); det.push('/heritage/' + items(h)[0].slug) } catch {}
  try { const d = await (await api.get('/api/v1/upazilas')).json(); det.push('/directory/' + items(d)[0].slug) } catch {}
  report.push({ details: det })
  for (const theme of ['light', 'dark']) {
    const ctx = await browser.newContext({ colorScheme: theme })
    await ctx.addInitScript((t) => { localStorage.setItem('jk-lang', 'bn'); localStorage.setItem('jk-theme', t) }, theme)
    const p = await ctx.newPage()
    for (const path of [...PUBLIC, ...det]) for (const w of (theme === 'light' ? WIDTHS : [360, 1440])) await scan(p, path, w, theme, w === 360 || w === 1440)
    await ctx.close()
  }
  // English pass for overflow (longer words)
  { const ctx = await browser.newContext(); await ctx.addInitScript(() => { localStorage.setItem('jk-lang', 'en') }); const p = await ctx.newPage()
    for (const path of [...PUBLIC, ...det]) for (const w of [360, 768]) await scan(p, path, w, 'en', false); await ctx.close() }
  await login(page)
  for (const path of ADMIN) for (const w of [360, 768, 1440]) await scan(page, path, w, 'admin', w !== 768)
  fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1))
})
