/**
 * Is the gameweek we are about to advise on still ahead of us?
 *
 * **A stop, not a prompt** (ruled 2026-09-10, STE-65). A refresh prompt says
 * *there is newer data, want it?* and can reasonably be declined. This says *the
 * week I am advising on has already been played.* There is nothing to weigh, and
 * putting the two in the same dismissible sheet teaches the manager to click past
 * a broken state the same way as a routine one.
 *
 * **This is the failure the whole guard exists for, and it is invisible.** The
 * feed marks a gameweek *current* until the following one locks, so keying off
 * the wrong flag produces confident advice about a week already played, every
 * week, with nothing on screen looking wrong. `is_next` is the one to advise on.
 *
 * A clock comparison and nothing fetched. The engine has no clock (ADR 0006), so
 * `now` is passed in and the check is pure.
 */

export type GameweekGuard =
  | { ok: true }
  | { ok: false; reason: 'deadline_passed'; gameweek: number; deadline: string }
  | { ok: false; reason: 'projections_disagree'; gameweek: number; covered: readonly number[] }
  | { ok: false; reason: 'no_projections'; gameweek: number }

/**
 * Which gameweeks the squad has projected points for, from the current file.
 *
 * **Only rows the current file wrote count.** Ingestion overwrites rows and
 * never deletes them, so a file that carries no figures leaves an older file's
 * behind, and those would pass for this week's.
 *
 * **And only the squad's.** A file covering other players and none of his would
 * still score his whole squad at zero.
 */
export function gameweeksCovered(
  rows: readonly { gameweek: number; playerId: number; feedReadId: string }[],
  squad: readonly number[],
  currentReads: readonly string[],
): number[] {
  const mine = new Set(squad)
  const current = new Set(currentReads)
  return [...new Set(rows.filter((r) => mine.has(r.playerId) && current.has(r.feedReadId)).map((r) => r.gameweek))]
}

export function checkGameweek(input: {
  gameweek: number
  deadlineTime: string
  /** Which gameweeks the projections cover, from `gameweeksCovered`. Empty means none. */
  projectionsCover: readonly number[]
  nowMs: number
}): GameweekGuard {
  const deadline = Date.parse(input.deadlineTime)
  if (Number.isFinite(deadline) && deadline <= input.nowMs) {
    return { ok: false, reason: 'deadline_passed', gameweek: input.gameweek, deadline: input.deadlineTime }
  }

  // The cheaper second form, and a genuinely independent one: the projections
  // file states which gameweeks it covers, so a disagreement means the two data
  // sources contradict each other rather than merely being old. Covering nothing
  // is its own reason: until STE-200 it was read as *unknown* and let through,
  // and the app advised on a squad of zeros.
  if (input.projectionsCover.length === 0) {
    return { ok: false, reason: 'no_projections', gameweek: input.gameweek }
  }
  if (!input.projectionsCover.includes(input.gameweek)) {
    return {
      ok: false,
      reason: 'projections_disagree',
      gameweek: input.gameweek,
      covered: [...input.projectionsCover].sort((a, b) => a - b),
    }
  }

  return { ok: true }
}
