import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron'
import { join, dirname } from 'path'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { fileURLToPath } from 'url'
import { spawn, exec, execFile } from 'child_process'
import { promisify } from 'util'
import {
  BADGE_PROFILES,
  FALLBACK_BADGE_ID,
  detectBadge,
  emptyConfig,
  isBadgeId,
  type BadgeConfig,
  type BadgeId,
  type BadgeProfile,
  type BadgeSelection
} from '../src/shared/badges'
import { applyEdits, mergeSecrets, readSecrets, renderSecrets, secretKeys, serializeValue, updateSecrets } from '../src/shared/secretsFile'

const execAsync = promisify(exec)
const execFileAsync = promisify(execFile)

// ESM __dirname polyfill
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

interface BadgeInfo {
  connected: boolean
  path: string | null
  mode: 'disk' | 'bootsel' | 'serial' | 'disconnected'
  serialPort: string | null
  detectedBadge: BadgeId | null
  selection: BadgeSelection
  badge: BadgeId
}

let mainWindow: BrowserWindow | null = null

// ==================== BADGE SELECTION ====================

interface AppSettings {
  badgeSelection: BadgeSelection
  lastDetectedBadge?: BadgeId
}

function settingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json')
}

function loadSettings(): AppSettings {
  try {
    const parsed = JSON.parse(fs.readFileSync(settingsPath(), 'utf-8'))
    return {
      badgeSelection: isBadgeId(parsed.badgeSelection) ? parsed.badgeSelection : 'auto',
      lastDetectedBadge: isBadgeId(parsed.lastDetectedBadge) ? parsed.lastDetectedBadge : undefined
    }
  } catch {
    return { badgeSelection: 'auto' }
  }
}

function saveSettings(settings: AppSettings): void {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true })
  fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), 'utf-8')
}

let settings: AppSettings = { badgeSelection: 'auto' }

function currentProfile(): BadgeProfile {
  return BADGE_PROFILES[findBadgePath().badge]
}

const createWindow = () => {
  // Use the CommonJS preload file directly (not the vite-built one)
  const preloadPath = process.env.VITE_DEV_SERVER_URL 
    ? join(__dirname, '../electron/preload.cjs')
    : join(__dirname, 'preload.cjs')
    
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false
    },
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: 16, y: 16 },
    backgroundColor: '#0d1117',
    show: false
  })

  // Show window when ready
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  // Load the app
  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
    mainWindow.webContents.openDevTools()
  } else {
    mainWindow.loadFile(join(__dirname, '../dist/index.html'))
  }

  // Open external links (docs, web simulator) in the default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(() => {
  settings = loadSettings()
  createWindow()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow()
  }
})

// IPC Handlers

// Find badge mount path (macOS/Linux: look for BADGER or RP2350 volume)
function findBadgePath(): BadgeInfo {
  const platform = process.platform
  let volumePaths: string[] = []

  if (platform === 'darwin') {
    volumePaths = ['/Volumes/BADGER', '/Volumes/RP2350']
  } else if (platform === 'linux') {
    const mediaUser = `/media/${process.env.USER}`
    volumePaths = [
      `${mediaUser}/BADGER`,
      `${mediaUser}/RP2350`,
      '/mnt/BADGER',
      '/mnt/RP2350'
    ]
  } else if (platform === 'win32') {
    // Check common drive letters
    for (const letter of ['D', 'E', 'F', 'G', 'H']) {
      volumePaths.push(`${letter}:\\`)
    }
  }

  for (const volPath of volumePaths) {
    if (fs.existsSync(volPath)) {
      // Check if it's disk mode (has secrets.py, main.py, or apps folder) or bootsel (RP2350)
      const isBootsel = volPath.includes('RP2350') || fs.existsSync(path.join(volPath, 'INFO_UF2.TXT'))
      const hasSecrets = fs.existsSync(path.join(volPath, 'secrets.py'))
      const hasMain = fs.existsSync(path.join(volPath, 'main.py'))
      const hasApps = fs.existsSync(path.join(volPath, 'apps'))
      const isDiskMode = hasSecrets || hasMain || hasApps
      
      if (isDiskMode || isBootsel) {
        const detectedBadge = isBootsel ? null : detectBadgeOnVolume(volPath)
        return withSelection({
          connected: true,
          path: volPath,
          mode: isBootsel ? 'bootsel' : 'disk',
          detectedBadge
        })
      }
    }
  }

  return withSelection({ connected: false, path: null, mode: 'disconnected', detectedBadge: null })
}

function withSelection(info: Omit<BadgeInfo, 'selection' | 'badge' | 'serialPort'>): BadgeInfo {
  if (info.detectedBadge && info.detectedBadge !== settings.lastDetectedBadge) {
    settings = { ...settings, lastDetectedBadge: info.detectedBadge }
    try {
      saveSettings(settings)
    } catch (error) {
      console.error('Failed to save settings:', error)
    }
  }
  const badge =
    settings.badgeSelection !== 'auto'
      ? settings.badgeSelection
      : info.detectedBadge ?? settings.lastDetectedBadge ?? FALLBACK_BADGE_ID
  return { ...info, serialPort: null, selection: settings.badgeSelection, badge }
}

// Like findBadgePath, but also looks for a running badge on USB serial when the
// selected badge is configured that way
async function getBadgeStatus(): Promise<BadgeInfo> {
  const status = findBadgePath()
  if (status.connected) return status
  const usesSerial = BADGE_PROFILES[status.badge].configTarget === 'serial'
  // On first run nothing is known yet, so a running badge on USB gets a hint to pick it
  const typeUnknown = settings.badgeSelection === 'auto' && !settings.lastDetectedBadge
  if (!usesSerial && !typeUnknown) return status
  const mpremote = await getMpremote()
  const port = mpremote ? await findBadgeSerialPort(mpremote) : null
  if (!port) return status
  return usesSerial ? { ...status, connected: true, mode: 'serial', serialPort: port } : { ...status, serialPort: port }
}

// Some firmware exposes apps at the volume root, some under system/
function appsDirs(volPath: string): string[] {
  return [path.join(volPath, 'apps'), path.join(volPath, 'system', 'apps')].filter(dir => fs.existsSync(dir))
}

function primaryAppsDir(volPath: string): string {
  return appsDirs(volPath)[0] ?? path.join(volPath, 'apps')
}

function findInstalledApp(volPath: string, appName: string): string | null {
  for (const dir of appsDirs(volPath)) {
    const candidate = path.join(dir, appName)
    if (fs.existsSync(candidate)) return candidate
  }
  return null
}

function isAppDir(dir: string): boolean {
  return fs.existsSync(path.join(dir, '__init__.py')) || fs.existsSync(path.join(dir, '__init__.mpy'))
}

function detectBadgeOnVolume(volPath: string): BadgeId | null {
  const apps = appsDirs(volPath).flatMap(dir => {
    try {
      return fs.readdirSync(dir)
    } catch {
      return []
    }
  })
  const readText = (file: string) => {
    try {
      return fs.readFileSync(path.join(volPath, file), 'utf-8')
    } catch {
      return ''
    }
  }
  // Only key names are inspected; secret values are never logged or returned
  return detectBadge({ apps, mainPy: readText('main.py'), secretKeys: secretKeys(readText('secrets.py')) })
}

// Get badge connection status
ipcMain.handle('badge:getStatus', async () => {
  return getBadgeStatus()
})

ipcMain.handle('badge:setSelection', async (_, selection: BadgeSelection) => {
  if (selection !== 'auto' && !isBadgeId(selection)) {
    return { success: false, error: `Unknown badge: ${selection}` }
  }
  settings = { ...settings, badgeSelection: selection }
  try {
    saveSettings(settings)
  } catch (error) {
    return { success: false, error: `Failed to save badge selection: ${error}` }
  }
  return { success: true, status: await getBadgeStatus() }
})

// Read secrets.py from badge
ipcMain.handle('badge:readConfig', async () => {
  const badgeInfo = findBadgePath()
  const profile = BADGE_PROFILES[badgeInfo.badge]

  if (profile.configTarget === 'serial') {
    return readConfigOverSerial(profile)
  }

  if (!badgeInfo.connected || badgeInfo.mode !== 'disk' || !badgeInfo.path) {
    return { success: false, error: 'Badge not connected in disk mode' }
  }

  const secretsPath = path.join(badgeInfo.path, 'secrets.py')

  if (!fs.existsSync(secretsPath)) {
    return { success: true, badge: profile.id, config: emptyConfig(profile) }
  }

  try {
    const content = fs.readFileSync(secretsPath, 'utf-8')
    return { success: true, badge: profile.id, config: readSecrets(content, profile) }
  } catch (error) {
    return { success: false, error: `Failed to read config: ${error}` }
  }
})

// Write secrets.py to badge, keeping any lines this app does not manage
ipcMain.handle('badge:writeConfig', async (_, config: BadgeConfig, expectedBadge?: BadgeId, baseline?: BadgeConfig) => {
  const badgeInfo = findBadgePath()
  const profile = BADGE_PROFILES[badgeInfo.badge]

  if (expectedBadge && expectedBadge !== profile.id) {
    return { success: false, error: 'The selected badge changed. Reload the configuration and try again.' }
  }
  if (profile.configTarget === 'serial') {
    return writeConfigOverSerial(profile, config, baseline)
  }
  if (!badgeInfo.connected || badgeInfo.mode !== 'disk' || !badgeInfo.path) {
    return { success: false, error: 'Badge not connected in disk mode' }
  }

  const secretsPath = path.join(badgeInfo.path, 'secrets.py')

  try {
    const existing = fs.existsSync(secretsPath) ? fs.readFileSync(secretsPath, 'utf-8') : null
    const wanted = applyEdits(readSecrets(existing ?? '', profile), config, baseline)
    const content = existing === null ? renderSecrets(profile, wanted) : updateSecrets(existing, profile, wanted)

    if (content !== existing) {
      fs.writeFileSync(secretsPath, content, { encoding: 'utf-8' })

      // Flush to the volume; important for USB mass storage devices
      try {
        const fd = fs.openSync(secretsPath, 'r')
        fs.fsyncSync(fd)
        fs.closeSync(fd)
      } catch {
        // fsync might not be supported on all filesystems, that's ok
      }
    }

    return { success: true, changed: content !== existing }
  } catch (error) {
    return { success: false, error: `Failed to write config: ${error}` }
  }
})

// Flash firmware (.uf2 file) - use async streaming to prevent UI blocking
ipcMain.handle('badge:flashFirmware', async (_, filePath: string) => {
  const badgeInfo = findBadgePath()
  
  if (!badgeInfo.connected || badgeInfo.mode !== 'bootsel' || !badgeInfo.path) {
    return { 
      success: false, 
      error: `Badge must be in BOOTSEL mode to flash firmware. ${BADGE_PROFILES[badgeInfo.badge].bootloader.full}`
    }
  }

  try {
    const fileName = path.basename(filePath)
    const destPath = path.join(badgeInfo.path, fileName)
    
    // Use promises-based fs for async copy to prevent UI blocking
    const fsPromises = fs.promises
    
    // Read the firmware file
    const firmwareData = await fsPromises.readFile(filePath)
    
    // Write to the badge volume
    await fsPromises.writeFile(destPath, firmwareData)
    
    // Note: The badge will automatically reboot after receiving the UF2 file
    // The volume will unmount, which is expected behavior
    
    return { 
      success: true, 
      message: 'Firmware uploaded! Badge will reboot automatically. The RP2350 drive will disappear - this is normal.' 
    }
  } catch (error) {
    // Check if the error is because the volume disappeared (badge rebooted)
    const errorMessage = error instanceof Error ? error.message : String(error)
    if (errorMessage.includes('ENOENT') || errorMessage.includes('EBUSY') || errorMessage.includes('ENODEV')) {
      return { 
        success: true, 
        message: 'Firmware upload initiated. Badge is rebooting - this is expected!' 
      }
    }
    return { success: false, error: `Failed to flash firmware: ${errorMessage}` }
  }
})

// Select firmware file dialog
ipcMain.handle('dialog:selectFirmware', async () => {
  const result = await dialog.showOpenDialog({
    title: 'Select Firmware File',
    filters: [
      { name: 'UF2 Firmware', extensions: ['uf2'] }
    ],
    properties: ['openFile']
  })

  if (result.canceled || result.filePaths.length === 0) {
    return { success: false, canceled: true }
  }

  return { success: true, filePath: result.filePaths[0] }
})

// List apps on badge
ipcMain.handle('badge:listApps', async () => {
  const badgeInfo = findBadgePath()
  
  if (!badgeInfo.connected || badgeInfo.mode !== 'disk' || !badgeInfo.path) {
    return { success: false, error: 'Badge not connected in disk mode' }
  }

  const allApps: { name: string; hasIcon: boolean }[] = []

  for (const appsPath of appsDirs(badgeInfo.path)) {
    try {
      const entries = fs.readdirSync(appsPath, { withFileTypes: true })
      entries
        .filter(entry => entry.isDirectory() && isAppDir(path.join(appsPath, entry.name)))
        .forEach(entry => {
          // Avoid duplicates
          if (!allApps.some(a => a.name === entry.name)) {
            allApps.push({
              name: entry.name,
              hasIcon: fs.existsSync(path.join(appsPath, entry.name, 'icon.png'))
            })
          }
        })
    } catch (error) {
      console.error(`Error scanning ${appsPath}:`, error)
    }
  }

  return { success: true, apps: allApps }
})

function isSafeAppName(appName: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(appName)
}

// Remove an app from the badge
ipcMain.handle('badge:removeApp', async (_event, appName: string) => {
  const badgeInfo = findBadgePath()
  const profile = BADGE_PROFILES[badgeInfo.badge]
  
  if (!badgeInfo.connected || badgeInfo.mode !== 'disk' || !badgeInfo.path) {
    return { success: false, error: 'Badge not connected in disk mode' }
  }
  if (!isSafeAppName(appName)) {
    return { success: false, error: `Invalid app name: ${appName}` }
  }

  if (profile.protectedApps.includes(appName)) {
    return { success: false, error: `Cannot remove system app: ${appName}` }
  }

  const appPath = findInstalledApp(badgeInfo.path, appName)
  
  if (!appPath) {
    return { success: false, error: `App not found: ${appName}` }
  }
  // When a badge has both folders, system/apps holds the built-in apps
  const userAppsDir = path.join(badgeInfo.path, 'apps')
  if (fs.existsSync(userAppsDir) && path.dirname(appPath) !== userAppsDir) {
    return { success: false, error: `Cannot remove built-in app: ${appName}` }
  }

  try {
    // Recursively delete the app folder
    await fs.promises.rm(appPath, { recursive: true, force: true })
    return { success: true, message: `Removed ${appName}` }
  } catch (error) {
    return { success: false, error: `Failed to remove app: ${error}` }
  }
})

// Folder of apps in the local badger/home clone that match the selected badge
function sourceAppsPath(profile: BadgeProfile): string {
  return path.join(getSimulatorPath(), profile.sourceDir, 'apps')
}

// Install an app from GitHub repo
ipcMain.handle('badge:installApp', async (_event, appName: string) => {
  const badgeInfo = findBadgePath()
  const profile = BADGE_PROFILES[badgeInfo.badge]
  
  if (!badgeInfo.connected || badgeInfo.mode !== 'disk' || !badgeInfo.path) {
    return { success: false, error: 'Badge not connected in disk mode' }
  }
  if (!isSafeAppName(appName)) {
    return { success: false, error: `Invalid app name: ${appName}` }
  }

  if (findInstalledApp(badgeInfo.path, appName)) {
    return { success: false, error: `App already exists: ${appName}` }
  }

  const targetPath = path.join(primaryAppsDir(badgeInfo.path), appName)
  const sourceAppPath = path.join(sourceAppsPath(profile), appName)
  
  if (!isAppDir(sourceAppPath)) {
    return { success: false, error: `App not found in repository. Please download the badger/home repository on the Simulator tab first.` }
  }

  try {
    // Copy app folder to badge
    await copyFolder(sourceAppPath, targetPath)
    return { success: true, message: `Installed ${appName}` }
  } catch (error) {
    return { success: false, error: `Failed to install app: ${error}` }
  }
})

const COPY_SKIP = new Set(['secrets.py', '.DS_Store', '__pycache__', '.git'])

// Helper function to recursively copy a folder
async function copyFolder(src: string, dest: string): Promise<void> {
  await fs.promises.mkdir(dest, { recursive: true })
  const entries = await fs.promises.readdir(src, { withFileTypes: true })
  
  for (const entry of entries) {
    if (COPY_SKIP.has(entry.name)) continue
    const srcPath = path.join(src, entry.name)
    const destPath = path.join(dest, entry.name)
    
    if (entry.isDirectory()) {
      await copyFolder(srcPath, destPath)
    } else {
      await fs.promises.copyFile(srcPath, destPath)
    }
  }
}

// Get available UI mods
ipcMain.handle('badge:getAvailableMods', async () => {
  if (!currentProfile().supportsMods) {
    return { success: true, mods: [] }
  }
  // Get mods from the app's badge-files/mods directory
  const appPath = app.isPackaged 
    ? path.join(process.resourcesPath, 'badge-files', 'mods')
    : path.join(__dirname, '..', 'badge-files', 'mods')
  
  const mods = []
  
  if (fs.existsSync(appPath)) {
    try {
      const entries = await fs.promises.readdir(appPath, { withFileTypes: true })
      for (const entry of entries) {
        if (entry.isDirectory()) {
          const initPath = path.join(appPath, entry.name, '__init__.py')
          if (fs.existsSync(initPath)) {
            mods.push({
              name: entry.name,
              description: entry.name === 'clean-badge' 
                ? 'Cleaner GitHub profile display with dark theme'
                : entry.name === 'clean-menu'
                  ? 'Cleaner app launcher with organized grid'
                  : `UI mod: ${entry.name}`
            })
          }
        }
      }
    } catch (error) {
      console.error('Error reading mods:', error)
    }
  }
  
  return { success: true, mods }
})

// Install a UI mod to the badge
ipcMain.handle('badge:installMod', async (_event, modName: string) => {
  const badgeInfo = findBadgePath()
  
  if (!badgeInfo.connected || badgeInfo.mode !== 'disk' || !badgeInfo.path) {
    return { success: false, error: 'Badge not connected in disk mode' }
  }
  if (!BADGE_PROFILES[badgeInfo.badge].supportsMods) {
    return { success: false, error: `UI mods are not available for the ${BADGE_PROFILES[badgeInfo.badge].name} badge` }
  }

  // Get mod source path
  const appPath = app.isPackaged 
    ? path.join(process.resourcesPath, 'badge-files', 'mods')
    : path.join(__dirname, '..', 'badge-files', 'mods')
  
  const modSourcePath = path.join(appPath, modName, '__init__.py')
  
  if (!fs.existsSync(modSourcePath)) {
    return { success: false, error: `Mod not found: ${modName}` }
  }

  // Determine target app based on mod name
  let targetAppName = ''
  if (modName === 'clean-badge') {
    targetAppName = 'badge'
  } else if (modName === 'clean-menu') {
    targetAppName = 'menu'
  } else {
    // Generic: assume mod name matches app name
    targetAppName = modName.replace('clean-', '')
  }

  // Find target path (check system/apps first, then apps)
  let targetPath = path.join(badgeInfo.path, 'system', 'apps', targetAppName, '__init__.py')
  if (!fs.existsSync(path.dirname(targetPath))) {
    targetPath = path.join(badgeInfo.path, 'apps', targetAppName, '__init__.py')
  }

  if (!fs.existsSync(path.dirname(targetPath))) {
    return { success: false, error: `Target app not found on badge: ${targetAppName}` }
  }

  try {
    // Create backup of original
    const backupPath = targetPath + '.original'
    if (fs.existsSync(targetPath) && !fs.existsSync(backupPath)) {
      await fs.promises.copyFile(targetPath, backupPath)
    }
    
    // Copy mod to target
    await fs.promises.copyFile(modSourcePath, targetPath)
    
    return { 
      success: true, 
      message: `Installed ${modName} mod. Original backed up as __init__.py.original` 
    }
  } catch (error) {
    return { success: false, error: `Failed to install mod: ${error}` }
  }
})

// Restore original app (undo mod)
ipcMain.handle('badge:restoreMod', async (_event, appName: string) => {
  const badgeInfo = findBadgePath()
  
  if (!badgeInfo.connected || badgeInfo.mode !== 'disk' || !badgeInfo.path) {
    return { success: false, error: 'Badge not connected in disk mode' }
  }

  // Find target path
  let targetPath = path.join(badgeInfo.path, 'system', 'apps', appName, '__init__.py')
  if (!fs.existsSync(path.dirname(targetPath))) {
    targetPath = path.join(badgeInfo.path, 'apps', appName, '__init__.py')
  }

  const backupPath = targetPath + '.original'
  
  if (!fs.existsSync(backupPath)) {
    return { success: false, error: 'No backup found. Cannot restore original.' }
  }

  try {
    await fs.promises.copyFile(backupPath, targetPath)
    return { success: true, message: `Restored original ${appName} app` }
  } catch (error) {
    return { success: false, error: `Failed to restore: ${error}` }
  }
})

// Get available apps from simulator repo
ipcMain.handle('badge:getAvailableApps', async () => {
  const appsPath = sourceAppsPath(currentProfile())
  
  if (!fs.existsSync(appsPath)) {
    return { success: false, error: 'badger/home is not downloaded yet. Download it on the Simulator tab to browse available apps.' }
  }

  try {
    const entries = await fs.promises.readdir(appsPath, { withFileTypes: true })
    const apps = entries
      .filter(entry => entry.isDirectory() && isAppDir(path.join(appsPath, entry.name)))
      .map(entry => ({
        name: entry.name,
        hasIcon: fs.existsSync(path.join(appsPath, entry.name, 'icon.png'))
      }))

    return { success: true, apps }
  } catch (error) {
    return { success: false, error: `Failed to list available apps: ${error}` }
  }
})

// Read badge.txt for eInk badges (if applicable)
ipcMain.handle('badge:readBadgeInfo', async () => {
  const badgeInfo = findBadgePath()
  
  if (!badgeInfo.connected || badgeInfo.mode !== 'disk' || !badgeInfo.path) {
    return { success: false, error: 'Badge not connected in disk mode' }
  }

  const badgeTxtPath = path.join(badgeInfo.path, 'badges', 'badge.txt')
  
  if (!fs.existsSync(badgeTxtPath)) {
    return {
      success: true,
      info: {
        event: 'Universe 2025',
        firstName: '',
        lastName: '',
        company: '',
        title: '',
        pronouns: '',
        handle: ''
      }
    }
  }

  try {
    const content = fs.readFileSync(badgeTxtPath, 'utf-8')
    const lines = content.split('\n').map(l => l.trim())
    
    return {
      success: true,
      info: {
        event: lines[0] || 'Universe 2025',
        firstName: lines[1] || '',
        lastName: lines[2] || '',
        company: lines[3] || '',
        title: lines[4] || '',
        pronouns: lines[5] || '',
        handle: lines[6] || ''
      }
    }
  } catch (error) {
    return { success: false, error: `Failed to read badge info: ${error}` }
  }
})

// Write badge.txt for eInk badges
ipcMain.handle('badge:writeBadgeInfo', async (_, info: {
  event: string
  firstName: string
  lastName: string
  company: string
  title: string
  pronouns: string
  handle: string
}) => {
  const badgeInfo = findBadgePath()
  
  if (!badgeInfo.connected || badgeInfo.mode !== 'disk' || !badgeInfo.path) {
    return { success: false, error: 'Badge not connected in disk mode' }
  }

  const badgesDir = path.join(badgeInfo.path, 'badges')
  const badgeTxtPath = path.join(badgesDir, 'badge.txt')
  
  // Ensure badges directory exists
  if (!fs.existsSync(badgesDir)) {
    fs.mkdirSync(badgesDir, { recursive: true })
  }

  const content = [
    info.event,
    info.firstName,
    info.lastName,
    info.company,
    info.title,
    info.pronouns,
    info.handle
  ].join('\n')

  try {
    fs.writeFileSync(badgeTxtPath, content, 'utf-8')
    return { success: true }
  } catch (error) {
    return { success: false, error: `Failed to write badge info: ${error}` }
  }
})

// ==================== SIMULATOR FUNCTIONALITY ====================

// Get simulator directory path (in user's home directory)
function getSimulatorPath(): string {
  const homeDir = process.env.HOME || process.env.USERPROFILE || ''
  return path.join(homeDir, '.github-badge-customizer', 'badger-home')
}

// Check if simulator is installed
ipcMain.handle('simulator:checkInstalled', async () => {
  const simPath = getSimulatorPath()
  const profile = currentProfile()
  const simulatorScript =
    profile.simulator.kind === 'pygame' ? path.join(simPath, profile.simulator.script) : undefined
  
  // The repository is "installed" when this badge's apps (and pygame script, if any) are present
  const isInstalled =
    fs.existsSync(sourceAppsPath(profile)) && (!simulatorScript || fs.existsSync(simulatorScript))
  
  return { 
    installed: isInstalled, 
    path: simPath,
    simulatorScript 
  }
})

// Setup simulator (clone repo, install pygame)
ipcMain.handle('simulator:setup', async () => {
  const simPath = getSimulatorPath()
  const parentDir = path.dirname(simPath)
  
  // Create parent directory if it doesn't exist
  if (!fs.existsSync(parentDir)) {
    fs.mkdirSync(parentDir, { recursive: true })
  }
  
  try {
    // Check if already cloned
    if (fs.existsSync(simPath)) {
      // The simulator writes secrets.py into the clone; restore them so the pull can't conflict
      for (const file of ['badge/secrets.py', 'badge25/secrets.py']) {
        try {
          await execFileAsync('git', ['checkout', '--', file], { cwd: simPath })
        } catch {
          // File not tracked in this revision
        }
      }
      await execFileAsync('git', ['pull', '--ff-only'], { cwd: simPath })
      return { success: true, message: 'Simulator updated!' }
    }
    
    // Clone the repository
    await execAsync(
      `git clone https://github.com/badger/home.git "${simPath}"`,
      { cwd: parentDir }
    )
    
    return { success: true, message: 'Simulator installed!' }
  } catch (error) {
    return { success: false, error: `Failed to setup simulator: ${error}` }
  }
})

// Check Python version
ipcMain.handle('simulator:checkPython', async () => {
  try {
    // On macOS, prefer Homebrew Python 3.12+
    let pythonCmd = 'python3'
    if (process.platform === 'darwin' && fs.existsSync('/opt/homebrew/bin/python3.12')) {
      pythonCmd = '/opt/homebrew/bin/python3.12'
    }
    
    const { stdout } = await execAsync(`${pythonCmd} --version`)
    const versionMatch = stdout.match(/Python (\d+)\.(\d+)\.(\d+)/)
    if (versionMatch) {
      const major = parseInt(versionMatch[1])
      const minor = parseInt(versionMatch[2])
      const version = `${major}.${minor}.${versionMatch[3]}`
      const compatible = major >= 3 && minor >= 10
      return { installed: true, version, compatible }
    }
    return { installed: true, version: stdout.trim(), compatible: false }
  } catch {
    return { installed: false, version: null, compatible: false }
  }
})

// Check if pygame is installed
ipcMain.handle('simulator:checkPygame', async () => {
  try {
    // On macOS, prefer Homebrew Python 3.12+
    let pythonCmd = 'python3'
    if (process.platform === 'darwin' && fs.existsSync('/opt/homebrew/bin/python3.12')) {
      pythonCmd = '/opt/homebrew/bin/python3.12'
    }
    
    await execAsync(`${pythonCmd} -c "import pygame"`)
    return { installed: true }
  } catch {
    return { installed: false }
  }
})

// Install pygame
ipcMain.handle('simulator:installPygame', async () => {
  try {
    // On macOS, prefer Homebrew Python 3.12+
    let pipCmd = 'pip3'
    if (process.platform === 'darwin' && fs.existsSync('/opt/homebrew/bin/pip3.12')) {
      pipCmd = '/opt/homebrew/bin/pip3.12 --break-system-packages'
    }
    
    await execAsync(`${pipCmd} install pygame`)
    return { success: true }
  } catch (error) {
    return { success: false, error: `Failed to install pygame: ${error}` }
  }
})

// Launch simulator with config
ipcMain.handle('simulator:launch', async (_, config: BadgeConfig, appPath?: string) => {
  const simPath = getSimulatorPath()
  const profile = currentProfile()
  if (profile.simulator.kind !== 'pygame') {
    return { success: false, error: `The ${profile.name} badge uses the web simulator at ${profile.simulator.url}` }
  }
  const simulatorScript = path.join(simPath, profile.simulator.script)
  const badgePath = path.join(simPath, profile.sourceDir)
  const secretsPath = path.join(badgePath, 'secrets.py')
  
  if (!fs.existsSync(simulatorScript)) {
    return { success: false, error: 'Simulator not installed. Please install first.' }
  }
  
  // Write secrets.py to simulator's badge directory
  try {
    const fieldLines = profile.configFields.map(field => `${field.key} = ${serializeValue(field, config[field.key])}`)
    const secretsContent = ['# Badge Configuration for Simulator', '# Generated by GitHub Badge Customizer', '', ...fieldLines, ''].join('\n')
    fs.writeFileSync(secretsPath, secretsContent, 'utf-8')
  } catch (error) {
    return { success: false, error: `Failed to write simulator config: ${error}` }
  }
  
  // Determine which app to launch
  const targetApp = appPath || path.join(badgePath, 'apps', 'menu')
  
  // Launch the simulator with Python 3.12 (required for simulator compatibility)
  let pythonCmd = process.platform === 'win32' ? 'python' : 'python3'
  
  // On macOS, prefer Homebrew Python 3.12+ which has pygame installed
  if (process.platform === 'darwin') {
    const brewPython = '/opt/homebrew/bin/python3.12'
    if (fs.existsSync(brewPython)) {
      pythonCmd = brewPython
    }
  }
  
  const args = [simulatorScript, '--scale', '4', targetApp]
  
  try {
    const child = spawn(pythonCmd, args, {
      cwd: simPath,
      detached: true,
      stdio: 'ignore'
    })
    
    child.unref() // Allow the app to continue running independently
    
    return { 
      success: true, 
      message: 'Simulator launched! A new window should appear.',
      pid: child.pid 
    }
  } catch (error) {
    return { success: false, error: `Failed to launch simulator: ${error}` }
  }
})

// List available apps in simulator
ipcMain.handle('simulator:listApps', async () => {
  const appsPath = sourceAppsPath(currentProfile())
  
  if (!fs.existsSync(appsPath)) {
    return { success: false, error: 'Simulator apps directory not found' }
  }
  
  try {
    const entries = fs.readdirSync(appsPath, { withFileTypes: true })
    const apps = entries
      .filter(entry => entry.isDirectory() && isAppDir(path.join(appsPath, entry.name)))
      .map(entry => ({
        name: entry.name,
        path: path.join(appsPath, entry.name),
        hasIcon: fs.existsSync(path.join(appsPath, entry.name, 'icon.png'))
      }))

    return { success: true, apps }
  } catch (error) {
    return { success: false, error: `Failed to list simulator apps: ${error}` }
  }
})

// Open simulator folder in file explorer
ipcMain.handle('simulator:openFolder', async () => {
  const simPath = getSimulatorPath()
  
  if (fs.existsSync(simPath)) {
    shell.openPath(simPath)
    return { success: true }
  }
  
  return { success: false, error: 'Simulator not installed' }
})

// ==================== USB SERIAL (mpremote) ====================

const BADGE_USB_ID = '2e8a:1101'

async function findMpremote(): Promise<string | null> {
  const home = process.env.HOME || process.env.USERPROFILE || ''
  const candidates = [
    'mpremote',
    '/opt/homebrew/bin/mpremote',
    '/usr/local/bin/mpremote',
    path.join(home, '.local', 'bin', 'mpremote')
  ]
  for (const candidate of candidates) {
    try {
      await execFileAsync(candidate, ['version'], { timeout: 5000 })
      return candidate
    } catch {
      // Try the next location
    }
  }
  return null
}

let cachedMpremote: string | null = null

async function getMpremote(): Promise<string | null> {
  if (!cachedMpremote) cachedMpremote = await findMpremote()
  return cachedMpremote
}

// Only one process can own the badge's serial port, so run sessions one at a time
let serialQueue: Promise<unknown> = Promise.resolve()
function withSerial<T>(task: () => Promise<T>): Promise<T> {
  const run = serialQueue.then(task, task)
  serialQueue = run.catch(() => undefined)
  return run
}

async function findBadgeSerialPort(mpremote: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(mpremote, ['devs'], { timeout: 5000 })
    const line = stdout.split('\n').find(l => l.toLowerCase().includes(BADGE_USB_ID))
    return line ? line.trim().split(/\s+/)[0] : null
  } catch {
    return null
  }
}

ipcMain.handle('serial:status', async () => {
  const mpremote = await getMpremote()
  const port = mpremote ? await findBadgeSerialPort(mpremote) : null
  return { mpremote: mpremote !== null, port }
})

// The badge reboots as soon as the command runs, so a dropped connection is expected
async function runRebootCommand(code: string, label: string) {
  if (!currentProfile().supportsSerialControl) {
    return { success: false, error: `${currentProfile().name} badges can't be switched over USB serial` }
  }
  const target = await serialTarget()
  if ('error' in target) return { success: false, error: target.error }
  try {
    await withSerial(() => execFileAsync(target.mpremote, ['connect', target.port, 'exec', code], { timeout: 15000 }))
  } catch (error) {
    const message = String(error)
    if (!/disconnect|device reports readiness|could not|timed out|SerialException|Errno|ETIMEDOUT/i.test(message)) {
      return { success: false, error: `Failed to switch to ${label}: ${message}` }
    }
  }
  return { success: true, message: `Badge is restarting into ${label}` }
}

ipcMain.handle('serial:enterDiskMode', async () =>
  runRebootCommand('import powman; powman.reset_into_msc()', 'disk mode')
)

ipcMain.handle('serial:enterBootloader', async () =>
  runRebootCommand('import machine; machine.bootloader()', 'bootloader mode')
)

async function serialTarget(): Promise<{ mpremote: string; port: string } | { error: string }> {
  const mpremote = await getMpremote()
  if (!mpremote) {
    return { error: 'mpremote not found. Install it with: python3 -m pip install mpremote' }
  }
  const port = await findBadgeSerialPort(mpremote)
  if (!port) {
    return { error: 'No running badge found on USB. If the BADGER drive is showing, eject it and let the badge restart.' }
  }
  return { mpremote, port }
}

const SECRETS_MARKER = '@@BADGE_SECRETS@@'
const READ_SECRETS_CODE = [
  'import json',
  'def _read(p):',
  '    try:',
  '        with open(p) as f:',
  '            return f.read()',
  '    except OSError:',
  '        return None',
  `print("${SECRETS_MARKER}" + json.dumps({"root": _read("/secrets.py"), "system": _read("/system/secrets.py")}))`
].join('\n')

async function readSecretsOverSerial(mpremote: string, port: string): Promise<{ root: string | null; system: string | null }> {
  const { stdout } = await execFileAsync(mpremote, ['connect', port, 'exec', READ_SECRETS_CODE], {
    timeout: 20000,
    maxBuffer: 1024 * 1024
  })
  const line = stdout.split('\n').find(l => l.startsWith(SECRETS_MARKER))
  if (!line) throw new Error('The badge did not return its settings')
  return JSON.parse(line.slice(SECRETS_MARKER.length))
}

async function resetBadge(mpremote: string, port: string): Promise<void> {
  try {
    await execFileAsync(mpremote, ['connect', port, 'reset'], { timeout: 10000 })
  } catch {
    // The port drops while the badge reboots
  }
}

async function readConfigOverSerial(profile: BadgeProfile) {
  const target = await serialTarget()
  if ('error' in target) return { success: false, error: target.error }
  try {
    const files = await withSerial(async () => {
      try {
        return await readSecretsOverSerial(target.mpremote, target.port)
      } finally {
        await resetBadge(target.mpremote, target.port)
      }
    })
    const { config, ignoredKeys } = mergeSecrets(files.system, files.root, profile)
    return { success: true, badge: profile.id, config, ignoredKeys }
  } catch (error) {
    return { success: false, error: `Failed to read config over USB: ${error}` }
  }
}

async function writeConfigOverSerial(profile: BadgeProfile, config: BadgeConfig, baseline?: BadgeConfig) {
  const target = await serialTarget()
  if ('error' in target) return { success: false, error: target.error }

  let tempDir: string | null = null
  try {
    return await withSerial(async () => {
      try {
        const files = await readSecretsOverSerial(target.mpremote, target.port)
        // Start from the file the badge actually uses so unmanaged keys survive
        const base = files.root ?? files.system
        const wanted = applyEdits(mergeSecrets(files.system, files.root, profile).config, config, baseline)
        const content = base ? updateSecrets(base, profile, wanted) : renderSecrets(profile, wanted)
        if (content === files.root) return { success: true, changed: false }

        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'badge-secrets-'))
        const tempFile = path.join(tempDir, 'secrets.py')
        fs.writeFileSync(tempFile, content, { encoding: 'utf-8', mode: 0o600 })
        await execFileAsync(target.mpremote, ['connect', target.port, 'fs', 'cp', tempFile, ':/secrets.py'], { timeout: 20000 })

        const check = await readSecretsOverSerial(target.mpremote, target.port)
        if (check.root !== content) throw new Error('The badge did not keep the new settings')
        return { success: true, changed: true }
      } finally {
        await resetBadge(target.mpremote, target.port)
      }
    })
  } catch (error) {
    return { success: false, error: `Failed to write config over USB: ${error}` }
  } finally {
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true })
  }
}
