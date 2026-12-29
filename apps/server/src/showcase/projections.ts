/**
 * Sample projections, for the showcase and nothing else.
 *
 * Fantasy Football IQ stopped publishing projected points in its free file in
 * late 2026, so the app has no number to work from. This invents one per player
 * per gameweek so the real product — engine, calls, reasoning — can be shown
 * working. It returns the shape that feed used to send, so everything after the
 * fetch is the production path unchanged.
 *
 * **This is not a projection model and must never become one** (CLAUDE.md, *Do
 * not*). It is reached only by an explicit `SHOWCASE=1`, never as a fallback when
 * the real feed fails, and `env.ts` refuses that switch anywhere but the dev
 * database. Every screen it feeds credits "Sample projections".
 *
 * Deterministic: the same published inputs give the same figures, because the
 * engine's own promise is that a figure which moves without an input moving is a
 * defect.
 */

export type SampleBootstrap = {
  elements: {
    id: number
    team: number
    element_type?: number
    status: string
    chance_of_playing_next_round: number | null
    form: string | null
    points_per_game?: string | null
    minutes?: number | null
  }[]
}

export type SampleFixture = {
  event: number | null
  team_h: number
  team_a: number
  team_h_difficulty: number
  team_a_difficulty: number
}

export type SamplePayload = { players: { fpl_id: number; gws: { gw: number; proj: number }[] }[] }

/** FPL's difficulty, 1 (easiest) to 5, as a nudge either side of an average game. */
const EASE: Readonly<Record<number, number>> = { 1: 1.2, 2: 1.12, 3: 1, 4: 0.88, 5: 0.78 }
const HOME = 1.05
const AWAY = 0.95
/** How far a player's figure may drift from the formula, either way. */
const VARIATION = 0.12

/**
 * A keeper's good run says less about his next match than a forward's does. Left
 * flat, two clean sheets made a goalkeeper the vice-captain. Keyed by FPL's
 * position: keeper, defender, midfielder, forward.
 */
const POSITION: Readonly<Record<number, number>> = { 1: 0.75, 2: 0.9, 3: 1, 4: 1.1 }

/** A fixed number in [-1, 1) for a player in a gameweek. Same pair, same number. */
function wobble(playerId: number, gameweek: number): number {
  let h = Math.imul(playerId, 0x9e3779b1) ^ Math.imul(gameweek, 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 13), 0x297a2d39)
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 31 - 1
}

/** Unavailable is zero; a doubt is scaled, because the real feed priced it in. */
function availability(e: SampleBootstrap['elements'][number]): number {
  if (e.status === 'a') return 1
  if (e.status === 'd') return (e.chance_of_playing_next_round ?? 50) / 100
  return 0
}

export function sampleProjections(
  bootstrap: SampleBootstrap,
  fixtures: readonly SampleFixture[],
  gameweeks: readonly number[],
): SamplePayload {
  const played = Math.max(1, Math.min(...gameweeks) - 1)

  return {
    players: bootstrap.elements.map((e) => {
      const average = Number(e.points_per_game ?? 0)
      const form = Number(e.form ?? 0)
      // Someone with one good cameo has a high average and is not a regular.
      const regular = Math.sqrt(Math.min(1, (e.minutes ?? 0) / (played * 90)))
      const base = Math.max(0, average * 0.65 + form * 0.35) * regular * availability(e) * (POSITION[e.element_type ?? 3] ?? 1)

      return {
        fpl_id: e.id,
        gws: gameweeks.map((gw) => {
          // One figure covering every match the gameweek holds — none is a blank
          // and scores nothing, two is a double. The feed's own contract.
          const matches = fixtures
            .filter((f) => f.event === gw && (f.team_h === e.team || f.team_a === e.team))
            .reduce((sum, f) => {
              const home = f.team_h === e.team
              const ease = EASE[home ? f.team_h_difficulty : f.team_a_difficulty] ?? 1
              return sum + ease * (home ? HOME : AWAY)
            }, 0)
          const proj = base * matches * (1 + VARIATION * wobble(e.id, gw))
          return { gw, proj: Math.round(proj * 10) / 10 }
        }),
      }
    }),
  }
}
