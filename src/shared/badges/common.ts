import type { ConfigField, ConfigGroup } from './types'

export const CONFIG_GROUPS: ConfigGroup[] = [
  { id: 'wifi', title: 'WiFi Settings', description: 'Configure your 2.4GHz WiFi network', iconClass: 'icon-[tabler--wifi]', tone: 'info' },
  { id: 'github', title: 'GitHub Settings', description: 'Your GitHub profile information', iconClass: 'icon-[tabler--brand-github]', tone: 'primary' },
  { id: 'contact', title: 'Contact Card', description: 'Details shared by the Contacts app', iconClass: 'icon-[tabler--address-book]', tone: 'warning' },
  { id: 'optional', title: 'Optional Settings', description: 'Additional configuration options', iconClass: 'icon-[tabler--adjustments]', tone: 'accent' }
]

export const wifiFields: ConfigField[] = [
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

export const githubFields: ConfigField[] = [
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
