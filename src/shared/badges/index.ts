// Each badge generation has its own profile file in this folder.
// To support a new badge, add a file like universe-2026.ts and list it in PROFILES.
import type { BadgeConfig, BadgeProfile as GenericBadgeProfile } from './types'
import { universe2025 } from './universe-2025'
import { universe2026 } from './universe-2026'

export * from './types'
export { CONFIG_GROUPS } from './common'

const PROFILES = [universe2025, universe2026] as const

export type BadgeId = (typeof PROFILES)[number]['id']
export type BadgeSelection = BadgeId | 'auto'
export type BadgeProfile = GenericBadgeProfile<BadgeId>

export const BADGE_PROFILES = Object.fromEntries(PROFILES.map(p => [p.id, p])) as Record<BadgeId, BadgeProfile>
export const BADGE_IDS: BadgeId[] = PROFILES.map(p => p.id)
export const FALLBACK_BADGE_ID: BadgeId = 'universe-2025'

export function isBadgeId(value: unknown): value is BadgeId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(BADGE_PROFILES, value)
}

export function emptyConfig(profile: BadgeProfile): BadgeConfig {
  return Object.fromEntries(profile.configFields.map(f => [f.key, f.defaultValue ?? '']))
}

export interface BadgeMarkers {
  apps: string[]
  mainPy: string
  secretKeys: string[]
}

// Scores the files on a mounted BADGER drive against each profile's markers.
// Returns null when no profile scores or the top score is tied.
export function detectBadge({ apps, mainPy, secretKeys }: BadgeMarkers): BadgeId | null {
  const has = (list: string[], items: string[]) => items.filter(i => list.includes(i)).length

  const scores = PROFILES.map(p => ({
    id: p.id,
    score:
      has(apps, p.detection.apps) +
      has(secretKeys, p.detection.secretKeys) +
      (p.detection.mainPy.test(mainPy) ? 2 : 0)
  })).sort((a, b) => b.score - a.score)

  const [best, next] = scores
  if (best.score === 0 || (next && next.score === best.score)) return null
  return best.id
}
