/**
 * The showcase stills and the silent walkthrough, from the real app.
 *
 *     node scripts/showcase/capture.mjs
 *
 * Starts the server with `SHOWCASE=1` (sample projected points, dev database
 * only) unless the app is already up, then drives it as a manager would. The
 * squad is live, and every call, conviction and line of reasoning is the app's
 * own. Needs `sign-in.mjs` to have been run once, and `ffmpeg` on the path.
 *
 * **The run is real, so it is as long as it is.** Each of its stages is sped up
 * to a couple of seconds in the finished video, and nothing else is.
 */

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { APP, OUT, ROOT, SESSION } from './paths.mjs'

const SCALE = 3
/** How long each stage of the run may last in the finished video, at most. */
const STAGE_SECONDS = 2.2

if (!existsSync(SESSION)) {
  console.error('No saved session. Run: node scripts/showcase/sign-in.mjs')
  process.exit(1)
}

const started = []
const up = (url) => fetch(url).then((r) => r.ok, () => false)
const pnpm = (args, env = {}) =>
  started.push(spawn('corepack', ['pnpm', ...args], { cwd: ROOT, env: { ...process.env, ...env }, stdio: 'ignore', detached: true }))

/**
 * A fresh build name each start: the app reuses a run when nothing has moved, and
 * a run by a different build is the one thing it never reuses (STE-185).
 */
if (!(await up('http://localhost:8787/api/health')))
  pnpm(['--filter', '@fpl/server', 'dev'], { SHOWCASE: '1', RAILWAY_GIT_COMMIT_SHA: `showcase-${Date.now()}` })
if (!(await up(APP))) pnpm(['--filter', '@fpl/client', 'exec', 'vite', '--port', '5173', '--strictPort'])
for (let i = 0; i < 40 && !((await up('http://localhost:8787/api/health')) && (await up(APP))); i++) {
  await new Promise((r) => setTimeout(r, 500))
}

const frames = mkdtempSync(join(tmpdir(), 'showcase-'))
const stills = `${OUT}/stills`
mkdirSync(stills, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome' })
const context = await browser.newContext({
  storageState: SESSION,
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: SCALE,
  hasTouch: true,
})

/** A soft ring where each tap lands, so a silent video can be followed. */
await context.addInitScript(() => {
  addEventListener('pointerdown', (e) => {
    const dot = document.createElement('div')
    dot.dataset.tap = ''
    dot.style.cssText =
      `position:fixed;left:${e.clientX - 22}px;top:${e.clientY - 22}px;width:44px;height:44px;border-radius:50%;` +
      'background:rgba(20,20,20,.28);border:2px solid rgba(255,255,255,.85);box-sizing:border-box;z-index:99999;pointer-events:none'
    document.body.append(dot)
    dot.animate([{ transform: 'scale(.6)', opacity: 1 }, { transform: 'scale(1.25)', opacity: 0 }], { duration: 650, easing: 'ease-out' })
      .finished.then(() => dot.remove())
  }, true)
})

const page = await context.newPage()
const cdp = await context.newCDPSession(page)

const shots = []
/** When the run entered each stage, and when it ended. */
const stages = []
let n = 0
cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
  const file = `${String(n++).padStart(6, '0')}.jpg`
  writeFileSync(join(frames, file), Buffer.from(data, 'base64'))
  shots.push({ file, at: metadata.timestamp })
  void cdp.send('Page.screencastFrameAck', { sessionId })
})

const pause = (ms) => page.waitForTimeout(ms)
const tap = async (locator, after = 1500) => {
  await locator.scrollIntoViewIfNeeded()
  const box = await locator.boundingBox()
  if (!box) throw new Error('nothing to tap')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await pause(after)
}
const still = async (name) => {
  await page.evaluate(() => { document.querySelectorAll('[data-tap]').forEach((d) => d.remove()) })
  await page.screenshot({ path: `${stills}/${name}.png` })
  console.log(`still: ${name}`)
}
/** A thumb's scroll, not a jump. */
const scroll = async (by, ms = 1100) => {
  const steps = Math.round(ms / 16)
  await page.mouse.move(195, 560)
  for (let i = 0; i < steps; i++) {
    const ease = (t) => t * t * (3 - 2 * t)
    await page.mouse.wheel(0, by * (ease((i + 1) / steps) - ease(i / steps)))
    await pause(16)
  }
  await pause(500)
}

const failures = []
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) failures.push(`${r.status()} ${r.url()}`) })

try {
  // Every take starts undecided, so a second capture shows the same story.
  // The first open of a gameweek reads every feed, which can take a minute. Asked
  // for quietly: Playwright's own error would print the session cookie.
  const world = async () => {
    const answer = await context.request.get(`${APP}/api/world`, { timeout: 90_000 }).catch(() => null)
    if (!answer) throw new Error('the app did not answer within ninety seconds')
    return answer.json()
  }
  const before = await world()
  if (before.error) throw new Error(`the app could not load the week: ${before.error}`)
  if (before.feedsReachable === false) throw new Error('the feeds could not be read; the server log says why')
  if (before.gameweekStop) throw new Error('FPL has not opened the next gameweek yet. Try again once it has.')
  if (before.attribution.name !== 'Sample projections') throw new Error('The server that is running is not in showcase mode.')
  for (const callKey of Object.keys(before.decisions)) {
    await context.request.post(`${APP}/api/decisions`, { data: { callKey, state: 'pending' } })
  }

  await page.goto(APP)
  await page.getByRole('tab', { name: 'Assistant' }).waitFor({ timeout: 60_000 })
  await page.evaluate(() => document.fonts.ready)
  await pause(1000)
  const section = (name) => page.getByRole('tab', { name, exact: true })
  const tab = (id) => page.getByTestId(`tab-${id}`)

  // Chrome sends a frame only when something moves, and the opening screen does
  // not. Without this the video starts at the first tap.
  writeFileSync(join(frames, 'opening.jpg'), await page.screenshot({ type: 'jpeg', quality: 92 }))
  shots.push({ file: 'opening.jpg', at: Date.now() / 1000 })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 390 * SCALE, maxHeight: 844 * SCALE })

  // The squad, then the numbers behind it.
  if ((await section('Squad').getAttribute('aria-selected')) !== 'true') await tap(section('Squad'))
  await pause(2200)
  await still('01-squad-pitch')
  await tap(section('Stat'), 2200)
  await still('02-squad-stats')

  // The run.
  await tap(section('Assistant'), 1600)
  const first = page.getByRole('button', { name: "Get this week's calls" })
  if (await first.isVisible()) await tap(first, 0)
  else {
    await tap(page.getByTestId('refresh'), 1800)
    await tap(page.getByRole('dialog', { name: /^Refresh/ }).getByRole('button', { name: /^Refresh/ }), 0)
  }
  await page.getByTestId('thinking').waitFor()
  await pause(1500)
  const running = page.locator('[data-testid=thinking] li[data-state=running]')
  const watching = (async () => {
    let last = null
    while (await page.getByTestId('thinking').isVisible()) {
      const now = await running.innerText({ timeout: 500 }).catch(() => last)
      if (now !== last) stages.push(Date.now() / 1000)
      last = now
      await new Promise((r) => setTimeout(r, 60))
    }
    stages.push(Date.now() / 1000)
  })()
  // The third step of five: some done, one running, some queued.
  await page.locator('[data-testid=thinking] li[data-state=done]').nth(1).waitFor({ timeout: 120_000 }).catch(() => {})
  await still('03-the-run')
  await page.getByTestId('thinking').waitFor({ state: 'hidden', timeout: 300_000 })
  await watching
  await pause(1500)
  const report = page.getByTestId('diff-sheet')
  if (await report.isVisible()) await tap(report.getByRole('button', { name: 'Got it' }))
  if (await page.getByRole('alert').isVisible()) throw new Error(`the run failed: ${await page.getByRole('alert').innerText()}`)

  // The week in one read.
  await tap(tab('overview'), 2800)
  await still('04-overview')
  await scroll(420)
  await pause(1200)
  await still('05-overview-calls')

  const decideAll = async (id, name, answers) => {
    await tap(tab(id), 2600)
    if (!(await page.getByRole('button', { name: /Select/ }).first().isVisible())) return still(name)
    await still(name)
    for (let i = 0; i < 8; i++) {
      const button = page.getByRole('button', { name: answers[i] ?? /Select/ }).first()
      if (!(await button.isVisible())) break
      if (i === 0 && id === 'transfer') {
        const how = page.getByRole('button', { name: /how this was calculated/i })
        if (await how.isVisible()) {
          await tap(how, 1200)
          await scroll(380)
          await pause(2200)
          await still('07-how-it-was-calculated')
          await scroll(-600, 700)
        }
      }
      await tap(button, 1900)
    }
  }
  await decideAll('transfer', '06-transfer', [/Select/, /Reject/])
  await decideAll('substitution', '08-substitution', [])
  await decideAll('captaincy', '09-captaincy', [])

  await tap(tab('overview'), 1800)
  await page.evaluate(() => scrollTo({ top: 0 }))
  await pause(1800)
  await still('10-week-decided')
  await cdp.send('Page.stopScreencast')

  const shown = await world()
  writeFileSync(`${OUT}/world.json`, JSON.stringify(shown, null, 2))
  const templated = shown.calls.filter((call) => call.reasoningSource === 'template' && !call.isReading && !call.isForced)
  // One or two is the app refusing a line that broke its own rules, usually on length.
  // All of them is the model never answering.
  if (templated.length > 0) console.warn(`WARNING: ${templated.length} of ${shown.calls.length} cards carry the fallback wording, not the model's.${templated.length === shown.calls.length ? ' Is Claude Code signed in?' : ''}`)
  if (!shown.calls.some((call) => call.category === 'transfer')) console.warn('WARNING: this week has no transfer call. Run it again for one (STE-201).')
  if (failures.length > 0) console.warn(`requests that failed:\n${failures.join('\n')}`)
} finally {
  await browser.close()
  for (const child of started) try { process.kill(-child.pid) } catch { /* already gone */ }
}

// Chrome sends a frame only when something moved, so each is held until the next.
const rateAt = (at) => {
  const i = stages.findLastIndex((from) => at >= from)
  if (i === -1 || i === stages.length - 1) return 1
  return Math.max(1, (stages[i + 1] - stages[i]) / STAGE_SECONDS)
}
const lines = shots.flatMap((s, i) => {
  const next = shots[i + 1]?.at ?? s.at + 1.5
  return [`file '${join(frames, s.file)}'`, `duration ${((next - s.at) / rateAt(s.at)).toFixed(4)}`]
})
writeFileSync(join(frames, 'list.txt'), `${lines.join('\n')}\nfile '${join(frames, shots.at(-1).file)}'\n`)

const encoded = spawnSync('ffmpeg', [
  '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(frames, 'list.txt'),
  '-vf', `fps=30,scale=${390 * SCALE}:${844 * SCALE}:flags=lanczos,format=yuv420p`,
  '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-movflags', '+faststart', `${OUT}/walkthrough.mp4`,
], { stdio: 'inherit' })
rmSync(frames, { recursive: true })
if (encoded.status !== 0) process.exit(1)
console.log(`${shots.length} frames; the run took ${(stages.at(-1) - stages[0]).toFixed(0)}s, sped up in the video.\nIn ${OUT}`)
