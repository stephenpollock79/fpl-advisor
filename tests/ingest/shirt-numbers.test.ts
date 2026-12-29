/**
 * Shirt numbers survive a feed read (STE-202).
 *
 * FPL sends every shirt number blank. Saving that blank wiped the numbers on
 * file, so each read fetched them all again and saved them one by one, and
 * opening the app took most of a minute. Run through the real ingest, against a
 * player table that remembers, because the fault was between the two steps and
 * neither was wrong alone.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown> & { id: number }

const state = vi.hoisted(() => ({
  table: new Map<number, Record<string, unknown>>(),
  elements: [] as Record<string, unknown>[],
  saves: [] as number[],
}))

vi.mock('../../apps/server/src/env.js', () => ({ loadEnv: () => ({ showcase: false }) }))
vi.mock('../../apps/server/src/ffiq/feed.js', () => ({ fetchProjections: async () => ({ players: [] }) }))
vi.mock('../../apps/server/src/fpl/feed.js', () => ({
  fetchBootstrap: async () => ({
    events: [{ id: 18, name: 'Gameweek 18', deadline_time: '2026-12-29T18:00:00Z', is_next: true, is_current: false, finished: false, data_checked: false }],
    teams: [{ id: 1, name: 'A', short_name: 'AAA' }, { id: 2, name: 'B', short_name: 'BBB' }],
    element_types: [{ id: 3, singular_name_short: 'MID' }],
    elements: state.elements,
  }),
  fetchFixtures: async () => [],
}))
vi.mock('../../apps/server/src/supabase.js', () => {
  return {
    referenceClient: () => ({
      from: (table: string) => ({
        select: () => ({
          range: async (from: number, to: number) => ({ data: [...state.table.values()].slice(from, to + 1), error: null }),
        }),
        insert: () => ({ select: () => ({ single: async () => ({ data: { id: 'read' }, error: null }) }) }),
        update: (change: Record<string, unknown>) => ({
          eq: async (_column: string, id: number) => {
            if (table === 'player') {
              state.saves.push(id)
              state.table.set(id, { ...state.table.get(id), ...change })
            }
            return { error: null }
          },
        }),
        upsert: async (rows: Row[]) => {
          if (table === 'player') for (const r of rows) state.table.set(r.id, { ...state.table.get(r.id), ...r })
          return { error: null }
        },
      }),
    }),
  }
})

const { ingestWorld } = await import('../../apps/server/src/ingest/run.js')

const element = (id: number, team = 1) => ({
  id, team, element_type: 3, first_name: 'A', second_name: 'B', web_name: 'B', squad_number: null, opta_code: `p${String(id)}`,
  status: 'a', news: '', news_added: null, chance_of_playing_next_round: null, now_cost: 50, form: '5.0',
  points_per_game: '5.0', minutes: 90, selected_by_percent: '1.0', total_points: 80, transfers_in: 0, transfers_out: 0,
})

/** What the Premier League has on each shirt, by Opta code. */
let league: Record<string, number>
const asked = vi.fn()
const shirt = (id: number) => state.table.get(id)?.['shirt_number'] ?? null
const read = async () => {
  asked.mockClear()
  state.saves = []
  await ingestWorld(() => {})
}

beforeEach(async () => {
  state.table.clear()
  state.elements = Array.from({ length: 450 }, (_, i) => element(i + 1))
  league = Object.fromEntries(state.elements.map((e, i) => [e['opta_code'] as string, (i % 99) + 1]))
  vi.stubGlobal('fetch', async (url: string) => {
    asked(url)
    const body = url.includes('/staff')
      ? { players: Object.entries(league).map(([opta, shirtNum]) => ({ altIds: { opta }, info: { shirtNum } })) }
      : { content: [{ id: 1 }] }
    return { ok: true, json: async () => body }
  })
  await read()
})

describe('shirt numbers across feed reads', () => {
  it('the first read fetches and saves them', () => {
    expect(asked).toHaveBeenCalled()
    expect(shirt(7)).toBe(7)
  })

  it('a second read keeps every number, and neither fetches nor saves any', async () => {
    await read()
    expect(shirt(7)).toBe(7)
    expect(asked).not.toHaveBeenCalled()
    expect(state.saves).toEqual([])
  })

  it('a new player gets his number, and nobody else is saved again', async () => {
    state.elements.push(element(900))
    league['p900'] = 42
    await read()
    expect(shirt(900)).toBe(42)
    expect(state.saves).toEqual([900])
  })

  it('a player who changes club gets his new number', async () => {
    state.elements[6] = element(7, 2)
    league['p7'] = 30
    await read()
    expect(shirt(7)).toBe(30)
    expect(state.saves).toEqual([7])
  })

  it('and never keeps his old club’s number when the new one cannot be found', async () => {
    state.elements[6] = element(7, 2)
    delete league['p7']
    await read()
    expect(shirt(7)).toBeNull()
  })
})
