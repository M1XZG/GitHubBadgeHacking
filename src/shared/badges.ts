// Badge profiles describe everything that differs between badge generations.
// To support a new badge, add a profile here and extend detectBadge().

export type BadgeId = 'universe-2025' | 'universe-2026'
export type BadgeSelection = BadgeId | 'auto'

export type ConfigValue = string
export type BadgeConfig = Record<string, ConfigValue>

export type ConfigGroupId = 'wifi' | 'github' | 'contact' | 'optional'

export interface ConfigGroup {
  id: ConfigGroupId
  title: string
  description: string
  // Full class name so Tailwind can find it when scanning sources
  iconClass: string
  tone: 'info' | 'primary' | 'accent' | 'warning'
}

export interface ConfigField {
  key: string
  label: string
  group: ConfigGroupId
  type: 'text' | 'password' | 'number' | 'select'
  placeholder?: string
  help?: string
  prefix?: string
  tag?: 'required' | 'optional'
  options?: { value: string; label: string }[]
  // Write `None` when empty instead of an empty string.
  nullable?: boolean
  defaultValue?: string
}

export type SimulatorProfile =
  | { kind: 'pygame'; script: string }
  | { kind: 'web'; url: string }

export interface BadgeProfile {
  id: BadgeId
  name: string
  hardware: string
  display: { width: number; height: number; hires?: { width: number; height: number } }
  // Folder inside https://github.com/badger/home that holds this badge's files
  sourceDir: string
  configFields: ConfigField[]
  // 'volume': secrets.py on the mounted drive. 'serial': /secrets.py on the
  // badge's writable root over USB serial, which takes priority over the drive copy.
  configTarget: 'volume' | 'serial'
  configNote?: string
  diskModeTip: string
  bootloader: { short: string; full: string }
  previewButtons: string[]
  protectedApps: string[]
  supportsMods: boolean
  supportsEinkInfo: boolean
  // Can be switched into disk mode or the bootloader over USB serial
  supportsSerialControl: boolean
  simulator: SimulatorProfile
  docsUrl: string
}

export const CONFIG_GROUPS: ConfigGroup[] = [
  { id: 'wifi', title: 'WiFi Settings', description: 'Configure your 2.4GHz WiFi network', iconClass: 'icon-[tabler--wifi]', tone: 'info' },
  { id: 'github', title: 'GitHub Settings', description: 'Your GitHub profile information', iconClass: 'icon-[tabler--brand-github]', tone: 'primary' },
  { id: 'contact', title: 'Contact Card', description: 'Details shared by the Contacts app', iconClass: 'icon-[tabler--address-book]', tone: 'warning' },
  { id: 'optional', title: 'Optional Settings', description: 'Additional configuration options', iconClass: 'icon-[tabler--adjustments]', tone: 'accent' }
]

const wifiFields: ConfigField[] = [
  {
    key: 'WIFI_SSID',
    label: 'Network Name (SSID)',
    group: 'wifi',
    type: 'text',
    placeholder: 'Your WiFi network name',
    help: 'Must be 2.4GHz network'
  },
  { key: 'WIFI_PASSWORD', label: 'Password', group: 'wifi', type: 'password', placeholder: 'WiFi password' }
]

const githubFields: ConfigField[] = [
  {
    key: 'GITHUB_USERNAME',
    label: 'GitHub Username',
    group: 'github',
    type: 'text',
    placeholder: 'octocat',
    prefix: '@',
    tag: 'required'
  },
  {
    key: 'GITHUB_TOKEN',
    label: 'Personal Access Token',
    group: 'github',
    type: 'password',
    placeholder: 'ghp_xxxxxxxxxxxx',
    tag: 'optional',
    help: 'For higher API rate limits (5000/hr vs 60/hr)'
  }
]

export const BADGE_PROFILES: Record<BadgeId, BadgeProfile> = {
  'universe-2025': {
    id: 'universe-2025',
    name: 'GitHub Universe 2025',
    hardware: 'Tufty Edition (Badger 2350)',
    display: { width: 160, height: 120 },
    sourceDir: 'badge25',
    configFields: [
      ...wifiFields,
      ...githubFields,
      {
        key: 'WEATHER_LOCATION',
        label: 'Weather Location',
        group: 'optional',
        type: 'text',
        placeholder: 'Auto-detect from IP',
        help: 'e.g., "Tokyo" or "London, GB"',
        nullable: true
      },
      {
        key: 'WLED_IP',
        label: 'WLED IP Address',
        group: 'optional',
        type: 'text',
        placeholder: '192.168.1.100',
        help: 'For WLED controller app',
        nullable: true
      }
    ],
    configTarget: 'volume',
    diskModeTip: 'Connect via USB and tap RESET twice to enter disk mode.',
    bootloader: {
      short: 'Hold HOME + tap RESET',
      full: 'Put your badge in BOOTSEL mode: Hold HOME button, tap RESET, then release HOME'
    },
    previewButtons: ['A', 'B', 'C'],
    protectedApps: ['menu', 'startup', 'badge'],
    supportsMods: true,
    supportsEinkInfo: true,
    supportsSerialControl: false,
    simulator: { kind: 'pygame', script: 'badge25/simulator/badge_simulator.py' },
    docsUrl: 'https://github.com/badger/home/tree/main/badge25'
  },
  'universe-2026': {
    id: 'universe-2026',
    name: 'GitHub Universe 2026',
    hardware: 'Tufty 2350 derivative with touch controls and IMU',
    display: { width: 160, height: 120, hires: { width: 320, height: 240 } },
    sourceDir: 'badge',
    configFields: [
      ...wifiFields,
      {
        key: 'REGION',
        label: 'Daylight Saving Region',
        group: 'wifi',
        type: 'select',
        defaultValue: 'eu',
        help: 'Used by the Clock app to apply daylight saving',
        options: [
          { value: 'us', label: 'United States' },
          { value: 'eu', label: 'Europe' },
          { value: 'australia', label: 'Australia' },
          { value: 'nz', label: 'New Zealand' },
          { value: 'chile', label: 'Chile' },
          { value: 'cuba', label: 'Cuba' },
          { value: 'egypt', label: 'Egypt' },
          { value: 'lebanon', label: 'Lebanon' },
          { value: 'moldova', label: 'Moldova' }
        ]
      },
      {
        key: 'TIMEZONE',
        label: 'Timezone Offset (hours from GMT)',
        group: 'wifi',
        type: 'number',
        defaultValue: '0',
        placeholder: '0',
        help: 'Standard time offset, e.g. 0, 1, -7 or 5.5'
      },
      ...githubFields,
      { key: 'CONTACT_NAME', label: 'Contact Name', group: 'contact', type: 'text', placeholder: 'Mona Lisa Octocat' },
      {
        key: 'CONTACT_LINKEDIN',
        label: 'LinkedIn Profile',
        group: 'contact',
        type: 'text',
        placeholder: 'linkedin.com/in/your-name'
      }
    ],
    configTarget: 'serial',
    configNote:
      'Settings are read and saved over USB while the badge is running, using the same /secrets.py file as the badge\'s Settings app. That file overrides secrets.py on the BADGER drive. Loading and saving restart the badge.',
    diskModeTip: 'Tap RESET twice, or open the Mass Storage app, to enter disk mode.',
    bootloader: {
      short: 'Hold BOOT + tap RESET',
      full: 'Put your badge in bootloader mode: on the back, hold BOOT, tap RESET, then release BOOT. You can also use the button below while the badge is running.'
    },
    previewButtons: ['<', '>', 'OK'],
    protectedApps: ['menu', 'startup', 'badge', 'system', 'settings', 'mass_storage'],
    supportsMods: false,
    supportsEinkInfo: false,
    supportsSerialControl: true,
    simulator: { kind: 'web', url: 'https://badger.github.io/editor' },
    docsUrl: 'https://github.com/badger/home/tree/main/badge'
  }
}

export const BADGE_IDS = Object.keys(BADGE_PROFILES) as BadgeId[]
export const FALLBACK_BADGE_ID: BadgeId = 'universe-2025'

export function isBadgeId(value: unknown): value is BadgeId {
  return typeof value === 'string' && value in BADGE_PROFILES
}

export function emptyConfig(profile: BadgeProfile): BadgeConfig {
  return Object.fromEntries(profile.configFields.map(f => [f.key, f.defaultValue ?? '']))
}

export interface BadgeMarkers {
  apps: string[]
  mainPy: string
  secretKeys: string[]
}

// Scores the files on a mounted BADGER drive. Returns null when unsure.
export function detectBadge({ apps, mainPy, secretKeys }: BadgeMarkers): BadgeId | null {
  const has = (list: string[], items: string[]) => items.filter(i => list.includes(i)).length

  const score2026 =
    has(apps, ['mass_storage', 'settings', 'system', 'flappy_mona', 'mona_pet', 'contacts']) +
    has(secretKeys, ['REGION', 'TIMEZONE', 'CONTACT_NAME', 'CONTACT_LINKEDIN']) +
    (/WAKE_DOUBLETAP|MENU_DIR|launch\(/.test(mainPy) ? 2 : 0)

  const score2025 =
    has(apps, ['wifi', 'flappy', 'monapet', 'sketch', 'wled', 'weather']) +
    has(secretKeys, ['WEATHER_LOCATION', 'WLED_IP']) +
    (/from badgeware import run, io/.test(mainPy) ? 2 : 0)

  if (score2026 === score2025) return null
  return score2026 > score2025 ? 'universe-2026' : 'universe-2025'
}
