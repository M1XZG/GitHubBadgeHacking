import { githubFields, wifiFields } from './common'
import { defineBadge } from './types'

export const universe2025 = defineBadge({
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
  docsUrl: 'https://github.com/badger/home/tree/main/badge25',
  detection: {
    apps: ['wifi', 'flappy', 'monapet', 'sketch', 'wled', 'weather'],
    secretKeys: ['WEATHER_LOCATION', 'WLED_IP'],
    mainPy: /from badgeware import run, io/
  }
})
