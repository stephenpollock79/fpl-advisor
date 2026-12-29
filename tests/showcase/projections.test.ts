/**
 * The showcase's sample figures, and the lock that keeps them out of the live app.
 *
 * No criterion identifiers: showcase mode is not in the PRD.
 */

import { describe, expect, it } from 'vitest'
import { DEV_PROJECT_REF, loadEnv } from '../../apps/server/src/env.js'
import { toProjectionRows } from '../../apps/server/src/ingest/projections.js'
import { sampleProjections } from '../../apps/server/src/showcase/projections.js'
// @ts-expect-error — a plain script with no types; the two refs are all that is read.
import { PROJECTS } from '../../scripts/projects.mjs'

const regular = { team: 1, status: 'a', chance_of_playing_next_round: null, form: '5.0', points_per_game: '5.0', minutes: 1530 }
const game = (event: number, team_h: number, team_a: number, difficulty = 3) => ({
  event, team_h, team_a, team_h_difficulty: difficulty, team_a_difficulty: difficulty,
})
const WEEKS = [18, 19, 20]
const figure = (element: object, fixtures = [game(18, 1, 2)], gw = 18) =>
  sampleProjections({ elements: [{ id: 7, ...regular, ...element }] }, fixtures, WEEKS)
    .players[0]?.gws.find((g) => g.gw === gw)?.proj

describe('sample projections', () => {
  it('gives the same figure for the same inputs', () => {
    expect(figure({})).toBeGreaterThan(0)
    expect(figure({})).toBe(figure({}))
  })

  it('gives an unavailable player nothing, and a doubt less than a fit one', () => {
    for (const status of ['i', 's', 'u', 'n']) expect(figure({ status })).toBe(0)
    expect(figure({ status: 'd', chance_of_playing_next_round: 50 })).toBeLessThan(figure({}) as number)
  })

  it('gives a blank nothing and a double one larger figure', () => {
    expect(figure({}, [game(18, 2, 3)])).toBe(0)
    const double = sampleProjections({ elements: [{ id: 7, ...regular }] }, [game(18, 1, 2), game(18, 3, 1)], WEEKS)
    expect(double.players[0]?.gws.filter((g) => g.gw === 18)).toHaveLength(1)
    expect(double.players[0]?.gws[0]?.proj).toBeGreaterThan(figure({}) as number)
  })

  it('favours the easier fixture and the regular starter', () => {
    expect(figure({}, [game(18, 1, 2, 2)])).toBeGreaterThan(figure({}, [game(18, 1, 2, 5)]) as number)
    expect(figure({ minutes: 45 })).toBeLessThan(figure({}) as number)
  })

  it('rates a keeper below an outfield player on the same record', () => {
    expect(figure({ element_type: 1 })).toBeLessThan(figure({ element_type: 4 }) as number)
  })

  it('is read by the production mapping unchanged', () => {
    const rows = toProjectionRows(sampleProjections({ elements: [{ id: 7, ...regular }] }, [game(18, 1, 2)], WEEKS), 'read')
    expect(rows.map((r) => r.gameweek)).toEqual(WEEKS)
    expect(rows[0]?.projectedPoints).toBe(figure({}))
  })
})

describe('sample projections cannot reach the live app', () => {
  const on = (ref: string, extra = {}) =>
    loadEnv({
      SUPABASE_URL: `https://${ref}.supabase.co`,
      SUPABASE_ANON_KEY: 'a',
      SUPABASE_SERVICE_KEY: 's',
      SESSION_COOKIE_SECRET: 'c',
      SHOWCASE: '1',
      ...extra,
    })

  it('starts against the dev database only', () => {
    expect(DEV_PROJECT_REF).toBe(PROJECTS.dev)
    expect(on(PROJECTS.dev).showcase).toBe(true)
    expect(() => on(PROJECTS.prod)).toThrow(/SHOWCASE/)
    expect(() => on('some-other-project')).toThrow(/SHOWCASE/)
    expect(() => on(PROJECTS.dev, { NODE_ENV: 'production' })).toThrow(/SHOWCASE/)
  })

  it('is off unless asked for', () => {
    expect(on(PROJECTS.prod, { SHOWCASE: undefined }).showcase).toBe(false)
    expect(on(PROJECTS.prod, { SHOWCASE: '0' }).showcase).toBe(false)
  })
})
