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

// Files on a mounted BADGER drive that hint at which badge it is.
export interface BadgeDetection {
  apps: string[]
  secretKeys: string[]
  // Matched against main.py; a match is worth two points.
  mainPy: RegExp
}

export interface BadgeProfile<Id extends string = string> {
  id: Id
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
  detection: BadgeDetection
}

// Keeps the literal id so the registry can derive the BadgeId union.
export function defineBadge<const Id extends string>(profile: BadgeProfile<Id>): BadgeProfile<Id> {
  return profile
}
