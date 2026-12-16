import { CONFIG_GROUPS, type BadgeConfig, type BadgeProfile, type ConfigField } from '../shared/badges'

interface ConfigurationPanelProps {
  profile: BadgeProfile
  config: BadgeConfig
  setConfig: (config: BadgeConfig) => void
  onSave: () => void
  onReload: () => void
  isLoading: boolean
  isConnected: boolean
  isLoaded: boolean
  ignoredKeys: string[]
}

const TONE_CLASSES = {
  info: { box: 'section-icon icon-info', text: 'text-info' },
  primary: { box: 'section-icon icon-primary', text: 'text-primary' },
  accent: { box: 'section-icon icon-accent', text: 'text-accent' },
  warning: { box: 'section-icon icon-warning', text: 'text-warning' }
} as const

function FieldInput({ field, value, onChange }: { field: ConfigField; value: string; onChange: (value: string) => void }) {
  if (field.type === 'select') {
    return (
      <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
        {field.options?.map(option => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    )
  }

  const inputType = field.type === 'number' ? 'number' : field.type

  if (field.prefix) {
    return (
      <div className="input flex items-center gap-2">
        <span className="text-base-content/50 font-medium">{field.prefix}</span>
        <input
          type={inputType}
          className="grow bg-transparent border-none outline-none text-base-content placeholder:text-base-content/40"
          placeholder={field.placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    )
  }

  return (
    <input
      type={inputType}
      step={field.type === 'number' ? '0.5' : undefined}
      className="input"
      placeholder={field.placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

export default function ConfigurationPanel({
  profile,
  config,
  setConfig,
  onSave,
  onReload,
  isLoading,
  isConnected,
  isLoaded,
  ignoredKeys
}: ConfigurationPanelProps) {
  const usesSerial = profile.configTarget === 'serial'
  // Over USB the form starts blank, so saving before loading would wipe settings
  const mustLoadFirst = usesSerial && !isLoaded

  const updateConfig = (key: string, value: string) => {
    setConfig({ ...config, [key]: value })
  }

  const labelFor = (key: string) => profile.configFields.find(f => f.key === key)?.label ?? key

  const groups = CONFIG_GROUPS.filter(group => profile.configFields.some(f => f.group === group.id))

  return (
    <div className="space-y-6">
      {groups.map(group => {
        const tone = TONE_CLASSES[group.tone]
        return (
          <div className="card" key={group.id}>
            <div className="card-body p-6">
              <div className="section-header">
                <div className={tone.box}>
                  <span className={`${group.iconClass} size-5 ${tone.text}`}></span>
                </div>
                <div>
                  <h2 className="text-lg font-bold text-base-content">{group.title}</h2>
                  <p className="text-sm text-base-content/50">{group.description}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {profile.configFields.filter(f => f.group === group.id).map(field => (
                  <div className="form-control" key={field.key}>
                    <label className="label">
                      <span className="label-text">{field.label}</span>
                      {field.tag === 'required' && <span className="badge badge-success badge-sm">Required</span>}
                      {field.tag === 'optional' && <span className="badge badge-neutral badge-sm">Optional</span>}
                    </label>
                    <FieldInput field={field} value={config[field.key] ?? ''} onChange={(value) => updateConfig(field.key, value)} />
                    {field.help && (
                      <label className="label">
                        <span className="label-text-alt">{field.help}</span>
                      </label>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )
      })}

      {ignoredKeys.length > 0 && (
        <div className="alert alert-warning">
          <span className="icon-[tabler--alert-triangle] size-5"></span>
          <span>
            Your badge is ignoring these values from secrets.py on the BADGER drive: {ignoredKeys.map(labelFor).join(', ')}.
            They're shown above, and saving will copy them to the file the badge uses.
          </span>
        </div>
      )}

      {profile.configNote && (
        <div className="alert alert-info">
          <span className="icon-[tabler--info-circle] size-5"></span>
          <span>{profile.configNote}</span>
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex items-center gap-4">
        {!isConnected && (
          <div className="alert alert-warning flex-1">
            <span className="icon-[tabler--alert-triangle] size-5"></span>
            <span>
              {usesSerial
                ? 'Connect your badge over USB and let it start normally. If the BADGER drive is showing, eject it first.'
                : 'Connect your badge in disk mode to save configuration'}
            </span>
          </div>
        )}
        {isConnected && mustLoadFirst && (
          <div className="alert alert-info flex-1">
            <span className="icon-[tabler--info-circle] size-5"></span>
            <span>Load your current settings from the badge before editing them.</span>
          </div>
        )}
        <div className="flex gap-3 ml-auto">
          <button
            className="btn btn-outline h-12 px-6 gap-2"
            onClick={onReload}
            disabled={!isConnected || isLoading}
            title="Reload configuration from badge"
          >
            <span className="icon-[tabler--refresh] size-5"></span>
            {mustLoadFirst ? 'Load from Badge' : 'Reload'}
          </button>
          <button
            className="btn btn-primary h-12 px-8 gap-2"
            onClick={onSave}
            disabled={!isConnected || isLoading || mustLoadFirst}
          >
            {isLoading ? (
              <span className="loading loading-spinner loading-sm"></span>
            ) : (
              <span className="icon-[tabler--device-floppy] size-5"></span>
            )}
            Save Configuration
          </button>
        </div>
      </div>
    </div>
  )
}
