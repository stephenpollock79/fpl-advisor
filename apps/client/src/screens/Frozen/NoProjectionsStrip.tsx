/**
 * Nobody has a projected figure for this gameweek (STE-200).
 *
 * The Squad screen shows a dash where each figure would be; this says why. It is
 * not the frozen strip: FPL is answering, and only the projections are absent.
 */

import type { World } from '../../api'
import styles from './FrozenStrip.module.css'

export function NoProjectionsStrip({ world }: { world: World }) {
  if (!world.projectionsMissing) return null
  return (
    <div className={styles.frozen} data-testid="no-projections">
      <p className={styles.only}>
        <strong>No projected points for Gameweek {world.gameweek.id}.</strong> Without them there are no calls. Your
        squad, prices and fixtures are not affected.
      </p>
    </div>
  )
}
