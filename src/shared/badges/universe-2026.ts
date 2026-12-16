import { githubFields, wifiFields } from './common'
import { defineBadge } from './types'

export const universe2026 = defineBadge({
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
  docsUrl: 'https://github.com/badger/home/tree/main/badge',
  detection: {
    apps: ['mass_storage', 'settings', 'system', 'flappy_mona', 'mona_pet', 'contacts'],
    secretKeys: ['REGION', 'TIMEZONE', 'CONTACT_NAME', 'CONTACT_LINKEDIN'],
    mainPy: /WAKE_DOUBLETAP|MENU_DIR|launch\(/
  }
})
