import type { BadgeConfig, BadgeId, BadgeSelection } from '../shared/badges'

export type { BadgeConfig }

export interface BadgePersonalInfo {
  firstName: string
  lastName: string
  title: string
  pronouns: string
  handle: string
  company: string
}

export interface AppInfo {
  name: string
  hasIcon: boolean
}

export interface ModInfo {
  name: string
  description: string
}

export interface SimulatorAppInfo {
  name: string
  path: string
  hasIcon: boolean
}

export interface BadgeStatus {
  connected: boolean
  path: string | null
  mode: 'disk' | 'bootsel' | 'serial' | 'disconnected'
  serialPort: string | null
  detectedBadge: BadgeId | null
  selection: BadgeSelection
  badge: BadgeId
}

export interface SerialStatus {
  mpremote: boolean
  port: string | null
}

export interface SimulatorStatus {
  installed: boolean
  path: string
  simulatorScript?: string
}

export interface PythonStatus {
  installed: boolean
  version: string | null
  compatible: boolean
}

export interface ElectronAPI {
  getBadgeStatus: () => Promise<BadgeStatus>
  setBadgeSelection: (selection: BadgeSelection) => Promise<{ success: boolean; status?: BadgeStatus; error?: string }>
  readConfig: () => Promise<{ success: boolean; badge?: BadgeId; config?: BadgeConfig; ignoredKeys?: string[]; error?: string }>
  writeConfig: (
    config: BadgeConfig,
    expectedBadge?: BadgeId,
    baseline?: BadgeConfig
  ) => Promise<{ success: boolean; changed?: boolean; error?: string }>
  flashFirmware: (filePath: string) => Promise<{ success: boolean; message?: string; error?: string }>
  selectFirmware: () => Promise<{ success: boolean; filePath?: string; canceled?: boolean }>
  listApps: () => Promise<{ success: boolean; apps?: AppInfo[]; error?: string }>
  removeApp: (appName: string) => Promise<{ success: boolean; message?: string; error?: string }>
  installApp: (appName: string) => Promise<{ success: boolean; message?: string; error?: string }>
  getAvailableApps: () => Promise<{ success: boolean; apps?: AppInfo[]; error?: string }>
  readBadgeInfo: () => Promise<{ success: boolean; info?: BadgePersonalInfo; error?: string }>
  writeBadgeInfo: (info: BadgePersonalInfo) => Promise<{ success: boolean; error?: string }>
  
  // UI Mods
  getAvailableMods: () => Promise<{ success: boolean; mods?: ModInfo[]; error?: string }>
  installMod: (modName: string) => Promise<{ success: boolean; message?: string; error?: string }>
  restoreMod: (appName: string) => Promise<{ success: boolean; message?: string; error?: string }>
  
  // Simulator APIs
  simulatorCheckInstalled: () => Promise<SimulatorStatus>
  simulatorSetup: () => Promise<{ success: boolean; message?: string; error?: string }>
  simulatorCheckPython: () => Promise<PythonStatus>
  simulatorCheckPygame: () => Promise<{ installed: boolean }>
  simulatorInstallPygame: () => Promise<{ success: boolean; error?: string }>
  simulatorLaunch: (config: BadgeConfig, appPath?: string) => Promise<{ success: boolean; message?: string; pid?: number; error?: string }>
  simulatorListApps: () => Promise<{ success: boolean; apps?: SimulatorAppInfo[]; error?: string }>
  simulatorOpenFolder: () => Promise<{ success: boolean; error?: string }>

  // USB serial
  serialStatus: () => Promise<SerialStatus>
  serialEnterDiskMode: () => Promise<{ success: boolean; message?: string; error?: string }>
  serialEnterBootloader: () => Promise<{ success: boolean; message?: string; error?: string }>
}

declare global {
  interface Window {
    electronAPI: ElectronAPI
  }
}

export {}
