/**
 * Which source ingestion reads, with the switch off, on, and off while the real
 * feed is down. The last is the one that matters: sample figures must never
 * appear because a feed failed.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ showcase: false, written: [] as Record<string, unknown>[] }))
const fetchProjections = vi.hoisted(() => vi.fn())

vi.mock('../../apps/server/src/env.js', () => ({ loadEnv: () => ({ showcase: state.showcase }) }))
vi.mock('../../apps/server/src/ffiq/feed.js', () => ({ fetchProjections }))
vi.mock('../../apps/server/src/pl/shirt-numbers.js', () => ({ ensureShirtNumbers: async () => {} }))
vi.mock('../../apps/server/src/fpl/feed.js', () => ({
  fetchBootstrap: async () => ({
    events: [{ id: 18, name: 'Gameweek 18', deadline_time: '2026-12-29T18:00:00Z', is_next: true, is_current: false, finished: false, data_checked: false }],
    teams: [{ id: 1, name: 'A', short_name: 'AAA' }, { id: 2, name: 'B', short_name: 'BBB' }],
    element_types: [{ id: 3, singular_name_short: 'MID' }],
    elements: [{
      id: 7, team: 1, element_type: 3, first_name: 'A', second_name: 'B', web_name: 'B', squad_number: 7,
      status: 'a', news: '', news_added: null, chance_of_playing_next_round: null, now_cost: 50, form: '5.0',
      points_per_game: '5.0', minutes: 1530, selected_by_percent: '1.0', total_points: 80, transfers_in: 0, transfers_out: 0,
    }],
  }),
  fetchFixtures: async () => [
    { id: 1, event: 18, team_h: 1, team_a: 2, kickoff_time: null, team_h_difficulty: 3, team_a_difficulty: 3, finished: false },
  ],
}))
vi.mock('../../apps/server/src/supabase.js', () => ({
  referenceClient: () => ({
    from: (table: string) => ({
      insert: () => ({ select: () => ({ single: async () => ({ data: { id: 'read' }, error: null }) }) }),
      upsert: async (rows: Record<string, unknown>[]) => {
        if (table === 'projection') state.written.push(...rows)
        return { error: null }
      },
    }),
  }),
}))

const { ingestWorld } = await import('../../apps/server/src/ingest/run.js')
const thisWeek = () => state.written.find((r) => r['gameweek'] === 18)?.['projected_points']

beforeEach(() => {
  state.showcase = false
  state.written = []
  fetchProjections.mockReset().mockResolvedValue({ players: [{ fpl_id: 7, gws: [{ gw: 18, proj: 99 }] }] })
})

describe('where projections are read from', () => {
  it('reads the real feed when showcase is off', async () => {
    await ingestWorld(() => {})
    expect(thisWeek()).toBe(99)
  })

  it('reads the samples, and never asks the feed, when showcase is on', async () => {
    state.showcase = true
    await ingestWorld(() => {})
    expect(fetchProjections).not.toHaveBeenCalled()
    expect(thisWeek()).toBeGreaterThan(0)
    expect(thisWeek()).not.toBe(99)
  })

  it('fails when the real feed fails, rather than substituting samples', async () => {
    fetchProjections.mockRejectedValue(new Error('feed down'))
    await expect(ingestWorld(() => {})).rejects.toThrow('feed down')
    expect(state.written).toEqual([])
  })
})
