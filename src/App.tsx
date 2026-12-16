import { useState, useEffect, useCallback, useRef } from 'react'
import Sidebar from './components/Sidebar'
import ConnectionStatus from './components/ConnectionStatus'
import ConfigurationPanel from './components/ConfigurationPanel'
import BadgePreview from './components/BadgePreview'
import FirmwarePanel from './components/FirmwarePanel'
import AppsPanel from './components/AppsPanel'
import BadgeInfoPanel from './components/BadgeInfoPanel'
import SimulatorPanel from './components/SimulatorPanel'
import Toast from './components/Toast'
import { BADGE_PROFILES, FALLBACK_BADGE_ID, emptyConfig, type BadgeConfig, type BadgeId, type BadgeSelection } from './shared/badges'
import type { BadgeStatus } from './types/electron'

export type TabType = 'config' | 'badge-info' | 'firmware' | 'apps' | 'simulator'

function App() {
  const [activeTab, setActiveTab] = useState<TabType>('config')
  const [badgeStatus, setBadgeStatus] = useState<BadgeStatus>({
    connected: false,
    path: null,
    mode: 'disconnected',
    serialPort: null,
    detectedBadge: null,
    selection: 'auto',
    badge: FALLBACK_BADGE_ID
  })
  const profile = BADGE_PROFILES[badgeStatus.badge]
  const [config, setConfig] = useState<BadgeConfig>(() => emptyConfig(profile))
  const [isLoading, setIsLoading] = useState(false)
  const [notification, setNotification] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null)
  const [configLoaded, setConfigLoaded] = useState(false) // Track if we've loaded config for this connection
  const [lastBadgePath, setLastBadgePath] = useState<string | null>(null) // Track which badge we loaded from
  const [loadedBadge, setLoadedBadge] = useState<BadgeId | null>(null) // Track which profile the config uses
  const [ignoredKeys, setIgnoredKeys] = useState<string[]>([])
  // Values as loaded from the badge; saves only send fields changed since then
  const [baseline, setBaseline] = useState<BadgeConfig | null>(null)
  const serialGoneSince = useRef<number | null>(null)

  // Check badge connection status
  const checkBadgeStatus = useCallback(async () => {
    if (!window.electronAPI) return
    
    try {
      const status = await window.electronAPI.getBadgeStatus()
      setBadgeStatus(status)
      
      // If connected in disk mode, read config ONLY if:
      // - We haven't loaded config yet for this badge, OR
      // - This is a different badge (or badge type) than before
      const usesSerial = BADGE_PROFILES[status.badge].configTarget === 'serial'
      if (usesSerial) {
        // Reading over USB interrupts the badge, so config is only loaded on request.
        // Keep it across the brief disconnect while the badge restarts.
        if (status.mode === 'serial') {
          serialGoneSince.current = null
        } else if (serialGoneSince.current === null) {
          serialGoneSince.current = Date.now()
        }
        // Longer than a restart, or in disk mode: the badge may have changed, so load again
        const stale =
          status.mode === 'disk' || status.mode === 'bootsel' ||
          (serialGoneSince.current !== null && Date.now() - serialGoneSince.current > 30000)
        const isNewBadge =
          status.badge !== loadedBadge || (status.serialPort !== null && lastBadgePath !== null && status.serialPort !== lastBadgePath)
        if (isNewBadge || (stale && configLoaded)) {
          setConfig(emptyConfig(BADGE_PROFILES[status.badge]))
          setConfigLoaded(false)
          setIgnoredKeys([])
          setBaseline(null)
          setLoadedBadge(status.badge)
          setLastBadgePath(null)
        }
      } else if (status.connected && status.mode === 'disk') {
        const isNewBadge = status.path !== lastBadgePath || status.badge !== loadedBadge
        if (!configLoaded || isNewBadge) {
          const result = await window.electronAPI.readConfig()
          if (result.success && result.config) {
            setConfig(result.config)
            setBaseline(result.config)
            setConfigLoaded(true)
            setIgnoredKeys(result.ignoredKeys ?? [])
            setLastBadgePath(status.path)
            setLoadedBadge(result.badge ?? status.badge)
          }
        }
      } else {
        if (!status.connected) {
          // Badge disconnected - reset the loaded flag so we reload when reconnected
          setConfigLoaded(false)
          setLastBadgePath(null)
        }
        if (status.badge !== loadedBadge) {
          setConfig(emptyConfig(BADGE_PROFILES[status.badge]))
          setBaseline(null)
          setLoadedBadge(status.badge)
        }
      }
    } catch (error) {
      console.error('Failed to check badge status:', error)
    }
  }, [configLoaded, lastBadgePath, loadedBadge])

  // Poll for badge connection
  useEffect(() => {
    checkBadgeStatus()
    const interval = setInterval(checkBadgeStatus, 3000)
    return () => clearInterval(interval)
  }, [checkBadgeStatus])

  // Show notification
  const showNotification = (type: 'success' | 'error' | 'info', message: string) => {
    setNotification({ type, message })
    // Toast component handles auto-dismiss
  }

  // Switch badge type (or back to auto-detect)
  const handleSelectBadge = async (selection: BadgeSelection) => {
    if (!window.electronAPI) return
    const result = await window.electronAPI.setBadgeSelection(selection)
    if (result.success && result.status) {
      setBadgeStatus(result.status)
      // Force a reload so the form matches the new badge's secrets.py format
      setConfigLoaded(false)
      setIgnoredKeys([])
      setBaseline(null)
    } else {
      showNotification('error', result.error || 'Failed to change badge')
    }
  }

  // Save configuration
  const handleSaveConfig = async () => {
    if (!window.electronAPI) {
      showNotification('error', 'Electron API not available')
      return
    }

    const invalid = profile.configFields.find(
      f => f.type === 'number' && config[f.key]?.trim() && !Number.isFinite(Number(config[f.key]))
    )
    if (invalid) {
      showNotification('error', `${invalid.label} must be a number`)
      return
    }

    setIsLoading(true)
    try {
      const result = await window.electronAPI.writeConfig(config, loadedBadge ?? undefined, baseline ?? undefined)
      if (result.success) {
        setBaseline(config)
        if (profile.configTarget === 'serial') setIgnoredKeys([])
        showNotification('success', result.changed === false ? 'No changes to save' : 'Configuration saved successfully!')
      } else {
        showNotification('error', result.error || 'Failed to save configuration')
      }
    } catch (error) {
      showNotification('error', `Error: ${error}`)
    } finally {
      setIsLoading(false)
    }
  }

  // Reload configuration from badge (manual refresh)
  const handleReloadConfig = async () => {
    if (!window.electronAPI || !badgeStatus.connected) return
    
    setIsLoading(true)
    try {
      const result = await window.electronAPI.readConfig()
      if (result.success && result.config) {
        setConfig(result.config)
        setBaseline(result.config)
        setConfigLoaded(true)
        setIgnoredKeys(result.ignoredKeys ?? [])
        setLoadedBadge(result.badge ?? badgeStatus.badge)
        if (profile.configTarget === 'serial') setLastBadgePath(badgeStatus.serialPort)
        showNotification('info', 'Configuration reloaded from badge')
      } else {
        showNotification('error', result.error || 'Failed to reload configuration')
      }
    } catch (error) {
      showNotification('error', `Error: ${error}`)
    } finally {
      setIsLoading(false)
    }
  }

  // Hide tabs that don't apply to the selected badge
  useEffect(() => {
    if (activeTab === 'badge-info' && !profile.supportsEinkInfo) setActiveTab('config')
  }, [activeTab, profile])

  const configConnected =
    badgeStatus.connected && badgeStatus.mode === (profile.configTarget === 'serial' ? 'serial' : 'disk')

  const badgeMismatch =
    badgeStatus.selection !== 'auto' &&
    badgeStatus.detectedBadge !== null &&
    badgeStatus.detectedBadge !== badgeStatus.selection

  return (
    <div className="flex h-screen bg-base-100">
      {/* Sidebar */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        profile={profile}
        selection={badgeStatus.selection}
        detectedBadge={badgeStatus.detectedBadge}
        onSelectBadge={handleSelectBadge}
      />

      {/* Main Content */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Draggable Title Bar Region */}
        <div className="h-10 bg-base-200/30 border-b border-base-300/30 drag-region flex items-center justify-end px-4">
          <div className="flex items-center gap-2 text-xs text-base-content/40">
            <span className="icon-[tabler--circle-filled] size-2"></span>
            <span>v1.0.0</span>
          </div>
        </div>
        
        {/* Header */}
        <header className="flex items-center justify-between px-8 py-5 border-b border-base-300/50 bg-base-200/20">
          <div>
            <h1 className="text-2xl font-bold text-base-content">
              {activeTab === 'config' && 'Badge Configuration'}
              {activeTab === 'badge-info' && 'Badge Display Info'}
              {activeTab === 'firmware' && 'Firmware Update'}
              {activeTab === 'apps' && 'Installed Apps'}
              {activeTab === 'simulator' && 'Badge Simulator'}
            </h1>
            <p className="text-sm text-base-content/50 mt-1">
              {activeTab === 'config' && `Configure WiFi, GitHub credentials, and other settings for your ${profile.name} badge`}
              {activeTab === 'badge-info' && 'Customize your badge display name and details'}
              {activeTab === 'firmware' && 'Flash new firmware to your badge'}
              {activeTab === 'apps' && 'View and manage installed badge applications'}
              {activeTab === 'simulator' && 'Test badge apps and preview your configuration'}
            </p>
          </div>
          <ConnectionStatus status={badgeStatus} onRefresh={checkBadgeStatus} />
        </header>

        {/* Content Area */}
        <main className="flex-1 overflow-auto p-8">
          {/* Toast Notification */}
          {notification && (
            <Toast
              type={notification.type}
              message={notification.message}
              onClose={() => setNotification(null)}
            />
          )}

          {!badgeStatus.connected && badgeStatus.serialPort && (
            <div className="alert alert-info mb-6">
              <span className="icon-[tabler--info-circle] size-5"></span>
              <span>
                A badge is connected over USB, but its type isn't known yet. Pick it under Badge in the sidebar, or
                tap RESET twice so it can be detected from its files.
              </span>
            </div>
          )}

          {badgeMismatch && badgeStatus.detectedBadge && (
            <div className="alert alert-warning mb-6">
              <span className="icon-[tabler--alert-triangle] size-5"></span>
              <span>
                The connected badge looks like a {BADGE_PROFILES[badgeStatus.detectedBadge].name} badge, but{' '}
                {profile.name} is selected. Switch to Auto-detect unless you're sure.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            {/* Left Panel - Configuration */}
            <div className="xl:col-span-2 space-y-6">
              {activeTab === 'config' && (
                <ConfigurationPanel
                  profile={profile}
                  config={config}
                  setConfig={setConfig}
                  onSave={handleSaveConfig}
                  onReload={handleReloadConfig}
                  isLoading={isLoading}
                  isConnected={configConnected}
                  isLoaded={configLoaded}
                  ignoredKeys={ignoredKeys}
                />
              )}
              {activeTab === 'badge-info' && profile.supportsEinkInfo && (
                <BadgeInfoPanel
                  isConnected={badgeStatus.connected && badgeStatus.mode === 'disk'}
                  showNotification={showNotification}
                />
              )}
              {activeTab === 'firmware' && (
                <FirmwarePanel
                  profile={profile}
                  badgeStatus={badgeStatus}
                  showNotification={showNotification}
                />
              )}
              {activeTab === 'apps' && (
                <AppsPanel
                  key={profile.id}
                  profile={profile}
                  isConnected={badgeStatus.connected && badgeStatus.mode === 'disk'}
                  canSwitchToDisk={badgeStatus.mode === 'serial'}
                  showNotification={showNotification}
                />
              )}
              {activeTab === 'simulator' && (
                <SimulatorPanel
                  key={profile.id}
                  profile={profile}
                  config={config}
                  showNotification={showNotification}
                />
              )}
            </div>

            {/* Right Panel - Status */}
            <div className="xl:col-span-1">
              <BadgePreview key={profile.id} profile={profile} config={config} isConnected={badgeStatus.connected} />
            </div>
          </div>
        </main>
      </div>
    </div>
  )
}

export default App
