/**
 * One sign-in, by hand, saved for the capture script to reuse.
 *
 *     node scripts/showcase/sign-in.mjs
 *
 * Opens the app in a real Chrome window and waits. The manager types his own
 * email and code; this reads neither. What is saved is the dev session cookie,
 * in a git-ignored folder on this machine.
 */

import { mkdirSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { APP, OUT, SESSION } from './paths.mjs'

mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: false })
const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
const page = await context.newPage()
await page.goto(APP)
console.log('Waiting for you to sign in, in the Chrome window that just opened…')

const deadline = Date.now() + 15 * 60_000
while (Date.now() < deadline) {
  const me = await context.request.get(`${APP}/api/me`).catch(() => null)
  if (me?.ok() && !(await me.json()).needsTeamLink) {
    await context.storageState({ path: SESSION })
    console.log('Signed in, and the session is saved.')
    await browser.close()
    process.exit(0)
  }
  await new Promise((r) => setTimeout(r, 2000))
}
await browser.close()
console.error('Nobody signed in within fifteen minutes.')
process.exit(1)
