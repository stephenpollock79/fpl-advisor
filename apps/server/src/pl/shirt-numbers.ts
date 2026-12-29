/**
 * Shirt numbers, from the Premier League's own public API.
 *
 * **A third source, and the only thing it supplies is this.** F1-AC-10 asks each
 * player slot to show a shirt number, and neither of the two feeds has one: FPL's
 * `squad_number` is null for all 654 players, and Fantasy Football IQ has no
 * number-shaped field at all (STE-112).
 *
 * **The join is `opta_code`.** FPL carries it on every element and the Premier
 * League carries the same identifier as `altIds.opta`, so the two match exactly
 * with no name-guessing. Measured on 2026-09-09: 530 of 654 FPL players matched,
 * and **253 of the 254 with ninety minutes or more** — effectively complete for
 * anyone who could be in a squad, and the misses are academy players who never
 * appear.
 *
 * **This is not a feed and must not become one.** A shirt number changes about
 * once a season, plus transfers. `ensureShirtNumbers` fetches only when the
 * numbers are largely missing or somebody is new or has moved, so it runs once
 * and then rarely — no schedule (CLAUDE.md forbids one), no manual step to
 * remember, and no twenty-one extra requests on every open.
 *
 * It also fails soft. A shirt number is decoration on a thirty-four pixel kit
 * with the player's surname printed beneath it; if this source is unreachable the
 * squad screen is unchanged but for a blank kit, so an error here must never take
 * down a read of the world.
 */

const PL_API = 'https://footballapi.pulselive.com/football'

/**
 * The Premier League's API expects a browser origin. Sent because the endpoint
 * requires it, not to disguise anything — this is the same public data the
 * premierleague.com squad pages show.
 */
const HEADERS = { Origin: 'https://www.premierleague.com', Accept: 'application/json' }

/** Below this many stored numbers, it is worth a fetch. Above it, leave well alone. */
const ENOUGH = 400

type PlayerNeedingNumber = { id: number; clubId: number; optaCode: string | null }

/** What is already stored about a player, as far as his shirt goes. */
export type ShirtOnFile = { clubId: number; shirtNumber: number | null }

/**
 * The number to keep when FPL sends none, which is always.
 *
 * Saving FPL's blank wiped every number on every read, and refetching them all
 * is what made opening the app slow (STE-202). A player who has changed club
 * keeps nothing: his old number on a new shirt would be wrong, not missing.
 */
export function numberToKeep(onFile: ShirtOnFile | undefined, clubId: number): number | null {
  return onFile?.clubId === clubId ? onFile.shirtNumber : null
}

/**
 * Fill in any missing shirt numbers, and do nothing at all if they are already
 * there.
 *
 * It asks when the numbers are largely missing, or when somebody is new or has
 * changed club since the last read. A player the Premier League does not list is
 * not a reason: about a fifth never match, so that would ask every time.
 *
 * Returns how many were written, so the caller can log a real figure rather than
 * asserting success.
 */
export async function ensureShirtNumbers(
  onFile: ReadonlyMap<number, ShirtOnFile>,
  players: PlayerNeedingNumber[],
  save: (numbers: { id: number; shirtNumber: number }[]) => Promise<void>,
  log: (message: string) => void = console.warn,
): Promise<number> {
  const kept = new Map(players.map((p) => [p.id, numberToKeep(onFile.get(p.id), p.clubId)]))
  const numbered = [...kept.values()].filter((n) => n !== null).length
  const newHere = players.some((p) => onFile.get(p.id)?.clubId !== p.clubId)
  if (numbered >= ENOUGH && !newHere) return 0

  let byOpta: Map<string, number>
  try {
    byOpta = await fetchShirtNumbers()
  } catch (cause) {
    // Soft by design. A blank kit is a cosmetic loss; a failed world read is not.
    log(`[shirt-numbers] could not reach the Premier League API: ${String(cause)}`)
    return 0
  }

  const found = players.flatMap((p) => {
    const number = p.optaCode === null ? undefined : byOpta.get(p.optaCode)
    return number === undefined ? [] : [{ id: p.id, shirtNumber: number }]
  })

  const changed = found.filter((f) => kept.get(f.id) !== f.shirtNumber)
  if (changed.length > 0) await save(changed)
  log(`[shirt-numbers] matched ${found.length} of ${players.length} players by opta code, saved ${changed.length}`)
  return changed.length
}

/** Every club's squad, reduced to opta identifier and number. */
export async function fetchShirtNumbers(season = 841): Promise<Map<string, number>> {
  const teams = await getJson<{ content: { id: number }[] }>(
    `/teams?pageSize=100&compSeasons=${season}&comps=1&altIds=true&page=0`,
  )

  const squads = await Promise.all(
    teams.content.map((team) =>
      getJson<{ players?: { altIds?: { opta?: string }; info?: { shirtNum?: number } }[] }>(
        `/teams/${team.id}/compseasons/${season}/staff?compSeasons=${season}&altIds=true`,
      ),
    ),
  )

  const byOpta = new Map<string, number>()
  for (const squad of squads) {
    for (const player of squad.players ?? []) {
      const opta = player.altIds?.opta
      const number = player.info?.shirtNum
      if (opta && typeof number === 'number') byOpta.set(opta, number)
    }
  }
  return byOpta
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${PL_API}${path}`, { headers: HEADERS })
  if (!response.ok) throw new Error(`Premier League ${path} responded ${response.status}`)
  return (await response.json()) as T
}
