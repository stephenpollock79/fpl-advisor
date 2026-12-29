/**
 * Assembling the one object every screen re-derives from (STE-103).
 *
 * Pure: rows in, world out. The database reads that feed it are injected at the
 * route, so everything worth asserting here is asserted without one.
 *
 * This is where the two feeds finally meet, and where getting the join wrong
 * would look like working software. The fixture below is deliberately awkward:
 * one blanking club, one doubling club, one ordinary club.
 */

import { describe, expect, it } from 'vitest'
import { assembleWorld } from '../../apps/server/src/world/assemble.js'

const gameweek = { id: 4, name: 'Gameweek 4', deadlineTime: '2026-09-12T17:30:00Z', isNext: true, isCurrent: false, finished: false, dataChecked: false }

const clubs = [
  { id: 1, name: 'Arsenal', shortName: 'ARS' },
  { id: 2, name: 'Brighton', shortName: 'BHA' },
  { id: 3, name: 'Chelsea', shortName: 'CHE' },
]

// Club 1 blanks in GW4. Club 2 doubles, playing 3 twice. Club 3 therefore also
// doubles — so club 3's own fixtures are the ordinary control in GW5 and GW6.
const fixtures = [
  { id: 1, gameweek: 4, homeClub: 2, awayClub: 3, kickoff: null, homeDifficulty: 2, awayDifficulty: 4, finished: false },
  { id: 2, gameweek: 4, homeClub: 3, awayClub: 2, kickoff: null, homeDifficulty: 3, awayDifficulty: 3, finished: false },
  { id: 3, gameweek: 5, homeClub: 1, awayClub: 2, kickoff: null, homeDifficulty: 5, awayDifficulty: 1, finished: false },
  { id: 4, gameweek: 6, homeClub: 2, awayClub: 1, kickoff: null, homeDifficulty: 2, awayDifficulty: 2, finished: false },
]

const players = [
  { id: 101, clubId: 1, position: 'GKP' as const, firstName: 'A', surname: 'Blanker', shirtName: 'Blanker', shirtNumber: 1 },
  { id: 102, clubId: 2, position: 'MID' as const, firstName: 'B', surname: 'Doubler', shirtName: 'Doubler', shirtNumber: 7 },
]

const squad = [
  { playerId: 101, isStarter: true, benchOrder: null, isCaptain: false, isVice: true },
  { playerId: 102, isStarter: true, benchOrder: null, isCaptain: true, isVice: false },
]

const states = [
  { feedReadId: 'r1', playerId: 101, status: 'a', news: null, newsAdded: null, chanceOfPlayingNextRound: null, nowCostTenths: 45, form: 2.1, selectedByPercent: 5.5, seasonPoints: 12, transfersIn: 100, transfersOut: 20 },
  { feedReadId: 'r1', playerId: 102, status: 'd', news: 'Knock', newsAdded: null, chanceOfPlayingNextRound: 75, nowCostTenths: 101, form: 6.4, selectedByPercent: 41.2, seasonPoints: 30, transfersIn: 900, transfersOut: 10 },
]

// Both are projected something. The blanking player's figure is deliberately
// non-zero: the feed is not wrong, it simply does not know about the blank.
const projections = [
  { gameweek: 4, playerId: 101, projectedPoints: 4.4, feedReadId: 'r1' },
  { gameweek: 4, playerId: 102, projectedPoints: 9.2, feedReadId: 'r1' },
]

const snapshot = {
  id: 's1',
  source: 'fpl_deadline' as const,
  capturedAt: '2026-09-09T12:00:00Z',
  bankTenths: 12,
  freeTransfers: 2,
  chipsRemaining: { wildcard: 'available', freehit: 'available', bboost: 'spent', '3xc': 'available' },
}

const world = () =>
  assembleWorld({ gameweek, snapshot, squad, players, clubs, fixtures, projections, projectionReads: ['r1'], states })

describe('F1-UP-01, F1-UP-02 · the two feeds meeting', () => {
  it('F1-UP-01: a blanking player projects 0.0, whatever the projections feed carries', () => {
    const blanker = world().players.find((p) => p.playerId === 101)

    // The feed said 4.4. The fixture table says no fixture. The count wins.
    expect(blanker?.fixtures).toEqual([])
    expect(blanker?.projectedPoints).toBe(0)
  })

  it('F1-UP-02: a doubling player keeps one figure across two fixtures', () => {
    const doubler = world().players.find((p) => p.playerId === 102)

    expect(doubler?.fixtures).toHaveLength(2)
    // Not 18.4. The figure already covers both matches; there is nothing to add.
    expect(doubler?.projectedPoints).toBe(9.2)
  })

  it('F1-UP-01, F1-UP-02: the pitch carries a count of each', () => {
    expect(world().blanks).toBe(1)
    expect(world().doubles).toBe(1)
  })

  it('F1-AC-11: each fixture names the opponent and which side of it the player is on', () => {
    const doubler = world().players.find((p) => p.playerId === 102)

    // Club 2 plays club 3 at home, then away. Difficulty is always the one facing
    // *this* player's club, never the opponent's — reading the wrong column would
    // colour every pill from the other team's point of view.
    expect(doubler?.fixtures).toEqual([
      { opponentClubId: 3, opponentShortName: 'CHE', isHome: true, difficulty: 2 },
      { opponentClubId: 3, opponentShortName: 'CHE', isHome: false, difficulty: 3 },
    ])
  })
})

describe('F1-AC-19 · the next three difficulties', () => {
  it('F1-AC-19: three entries, and a blank is null rather than zero', () => {
    const blanker = world().players.find((p) => p.playerId === 101)

    // Club 1: blanks in GW4; hosts club 2 in GW5, where the difficulty *facing
    // club 1* is 5, not the 1 facing their opponent; away in GW6 at difficulty 2.
    //
    // That first pair is the trap this test exists for. Both numbers are on the
    // same fixture row, and taking the wrong one colours every pill from the other
    // team's point of view — a hard fixture rendered green.
    //
    // A blank is an absence, not a difficulty of zero: zero would colour as the
    // easiest fixture there is.
    expect(blanker?.nextThree).toEqual([null, 5, 2])
  })

  it('F1-AC-19: a double contributes both of its difficulties to the first slot', () => {
    const doubler = world().players.find((p) => p.playerId === 102)

    // The first bar splits into two half-width bars, so it needs both numbers.
    expect(doubler?.nextThree[0]).toEqual([2, 3])
  })
})

describe('the header, and what the world does not carry', () => {
  it('F1-AC-06, F1-AC-07, F1-AC-08: the deadline, the balance, the transfers and the four chips', () => {
    const w = world()

    // The gameweek advised on is the one flagged next — established upstream and
    // carried here, so no screen re-derives it.
    expect(w.gameweek).toEqual({ id: 4, name: 'Gameweek 4', deadlineTime: '2026-09-12T17:30:00Z' })
    expect(w.snapshot.bankTenths).toBe(12)
    expect(w.snapshot.freeTransfers).toBe(2)
    expect(Object.keys(w.snapshot.chipsRemaining)).toHaveLength(4)
  })

  it('carries the attribution link the licence requires', () => {
    expect(world().attribution.href).toBe('https://fantasyfootballiq.app')
  })

  it('F1-AC-22: carries no totals, so no total can disagree with its players', () => {
    // Squad and bench totals are summed from the players shown, at render. A
    // stored total is a second answer that can drift from the first.
    expect(world()).not.toHaveProperty('squadPoints')
    expect(world()).not.toHaveProperty('benchPoints')
  })
})

describe('F1-AC-10 · the name on screen is the name FPL prints', () => {
  it('F1-AC-10: a player whose shirt name differs from his second name shows the shirt name', () => {
    // **The trigger is the mismatch**, which is the only case that matters —
    // for most players the two are identical and any test would pass. João
    // Pedro's second name is "Junqueira de Jesus", which overflowed a call card
    // on 2026-09-15 and matched the wrong player in a screenshot the same
    // evening. A test using a player where they agree proves nothing.
    const shown = assembleWorld({
      gameweek, snapshot, clubs, fixtures, projections, projectionReads: ['r1'], states,
      players: [
        { id: 101, clubId: 2, position: 'FWD', firstName: 'João', surname: 'Junqueira de Jesus', shirtName: 'João Pedro', shirtNumber: 9 },
      ],
      squad: [{ playerId: 101, isStarter: true, benchOrder: null, isCaptain: false, isVice: false }],
    })

    expect(shown.players[0]?.name).toBe('João Pedro')
  })

  it('F1-AC-10: a row read before the shirt name existed falls back to the second name', () => {
    const shown = assembleWorld({
      gameweek, snapshot, clubs, fixtures, projections, projectionReads: ['r1'], states,
      players: [
        { id: 101, clubId: 2, position: 'FWD', firstName: 'Erling', surname: 'Haaland', shirtName: '', shirtNumber: 9 },
      ],
      squad: [{ playerId: 101, isStarter: true, benchOrder: null, isCaptain: false, isVice: false }],
    })

    expect(shown.players[0]?.name).toBe('Haaland')
  })
})

describe('A call the world cannot carry out says so, rather than claiming nothing was worth doing (STE-142)', () => {
  /**
   * **The trigger is a call stored as live that the world read then refuses.**
   * That is the only circumstance this rule is about, and it is the one the
   * screen had no honest word for: every suppressed call fell back to
   * `incumbent_wins`, the engine's term for *net ≤ 0, the holder is simply
   * better*. So a transfer that could not be executed was shown as "no transfer
   * is worth making this week" — the opposite of the truth, not a softer form
   * of it.
   *
   * Asserting the flag alone would not reach the defect: the flag was already
   * right. The wrong thing was the word attached to it.
   */
  const transferCall = {
    key: 'transfer:out=101:in=102',
    position: 0,
    category: 'transfer' as const,
    shape: 'transfer' as const,
    outPlayerId: 101,
    inPlayerId: 102,
    net: 4.1,
    conviction: 77,
    band: 'strong' as const,
    k: 2,
    pointsHit: 0,
    costTenths: 8,
    isForced: true,
    isReading: false,
    readingReason: null,
    watch: false,
    watchReason: null,
    reasoning: 'x',
    reasoningSource: 'model' as const,
    breakdown: null,
    alternatives: null,
  }

  it('an incoming player already in the squad is reported as no longer possible, never as the holder winning', () => {
    // 102 is in the squad, so buying him is not a transfer at all any more.
    const shown = assembleWorld({
      gameweek,
      snapshot,
      squad,
      players,
      clubs,
      fixtures,
      projections,
      projectionReads: ['r1'],
      states,
      calls: [transferCall as never],
    })

    const call = shown.calls[0]
    expect(call?.isReading).toBe(true)
    expect(call?.readingReason).toBe('unexecutable')
    // The word that was wrong. `incumbent_wins` says the holder is ahead, which
    // is a claim about the arithmetic and not about whether the move is open.
    expect(call?.readingReason).not.toBe('incumbent_wins')
  })
})

describe('A call demoted by the world read is reported, whichever way it was demoted (STE-142)', () => {
  /**
   * **The first version of this log gated on `unexecutable` and stayed silent**
   * against a live screen showing exactly the state it was written for. A call
   * stops being a call two ways, and only one of them is *cannot be done*.
   *
   * The trigger here is the other one: the figures re-derived below the bar. It
   * must go red if the gate narrows again, which is the mistake being guarded.
   */
  const spy = () => {
    const lines: string[] = []
    const original = console.warn
    console.warn = (line: unknown) => lines.push(String(line))
    return { lines, restore: () => (console.warn = original) }
  }

  const liveCall = {
    key: 'substitution:out=102:in=101',
    position: 0,
    category: 'substitution' as const,
    // A real shape. This read `'substitution'`, which is not one — the `as never`
    // below let an invalid value through, and the identity switch's old default
    // arm absorbed it without anyone noticing (STE-151).
    shape: 'upgrade_swap' as const,
    outPlayerId: 102,
    inPlayerId: 101,
    net: 4.1,
    conviction: 77,
    band: 'strong' as const,
    k: 2,
    pointsHit: 0,
    costTenths: 0,
    isForced: false,
    isReading: false,
    readingReason: null,
    watch: false,
    watchReason: null,
    reasoning: 'x',
    reasoningSource: 'model' as const,
    breakdown: null,
    alternatives: null,
  }

  it('names the call, why it was demoted, and both sets of figures', () => {
    // 102 projects 9.2 and 101 projects 4.4, so swapping 102 out for 101 can
    // only come back negative. The stored +4.10 cannot be reproduced, and the
    // world demotes it without it ever being unexecutable — the case the first
    // version of this line missed.
    const watch = spy()
    try {
      assembleWorld({
        gameweek,
        snapshot,
        squad,
        players,
        clubs,
        fixtures,
        projections,
        projectionReads: ['r1'],
        states,
        calls: [liveCall as never],
      })
    } finally {
      watch.restore()
    }

    const line = watch.lines.find((l) => l.includes('shown as a reading'))
    expect(line).toBeDefined()
    expect(line).toContain('substitution:out=102:in=101')
    // Both figures, so the next occurrence names the divergence rather than
    // implying one.
    expect(line).toContain('stored net 4.10')
    expect(line).toContain('now net')
  })
})
