import React from 'react'
import { useTranslation } from 'react-i18next'
import Button from '../ui/button'
import { useSettings } from '../../context/userContext'
import { controlLabel, keyLabel, presetName, useKeyboardLayout } from '../../lib/kbmlabels'
import { askConfirm, askText } from '../../lib/confirm'
import {
    allPresets,
    copyPreset,
    DEFAULT_PRESET_ID,
    exportPreset,
    findPreset,
    getBuiltinPreset,
    importPreset,
    KbmPreset,
    MAX_PRESET_NAME,
    MAX_USER_PRESETS,
    sanitizePreset,
    sanitizeUserPresets,
} from '../../../shared/kbmPresets'
import {
    clampComboDelayMs,
    clampCurve,
    clampMouseSensitivity,
    clampPrecisionPercent,
    clampPush,
    clampRampMs,
    clampSmoothingMs,
    clampSteerReturnMs,
    clampYRatio,
    MAX_CONTROLS_PER_KEY,
    mouseButtonCode,
    MouseMode,
    PAD_CONTROLS,
    PadControl,
    wheelCode,
} from '../../../shared/virtualPad'

// Keyboard to Gamepad settings: mouse on a stick, presets (built-in genres are read-only), bindings by physical key,
// and the feel of each user preset. Every control is a plain button, input or select, so the gamepad navigation of
// the settings pages reaches all of them.

type NumberField = 'curve' | 'push' | 'smoothingMs' | 'yRatio' | 'steerReturnMs' | 'stickRampMs' | 'triggerRampMs' | 'precisionPercent' | 'comboDelayMs'

const SLIDERS: { field: NumberField; min: number; max: number; step: number; clamp: (v: unknown) => number; unit: string }[] = [
    { field: 'curve', min: 0.5, max: 3, step: 0.05, clamp: clampCurve, unit: '' },
    { field: 'push', min: 0, max: 0.4, step: 0.01, clamp: clampPush, unit: '' },
    { field: 'smoothingMs', min: 0, max: 60, step: 1, clamp: clampSmoothingMs, unit: ' ms' },
    { field: 'yRatio', min: 0.5, max: 2, step: 0.05, clamp: clampYRatio, unit: '×' },
    { field: 'steerReturnMs', min: 0, max: 2000, step: 10, clamp: clampSteerReturnMs, unit: ' ms' },
    { field: 'stickRampMs', min: 0, max: 300, step: 5, clamp: clampRampMs, unit: ' ms' },
    { field: 'triggerRampMs', min: 0, max: 300, step: 5, clamp: clampRampMs, unit: ' ms' },
    { field: 'precisionPercent', min: 20, max: 80, step: 1, clamp: clampPrecisionPercent, unit: ' %' },
    { field: 'comboDelayMs', min: 0, max: 300, step: 5, clamp: clampComboDelayMs, unit: ' ms' },
]

const MOUSE_MODES: MouseMode[] = ['off', 'camera', 'steering']

function downloadText(name: string, text: string) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// Built with RegExp(): the renderer tsconfig targets ES5, which rejects the u flag in a literal (Chromium supports it).
const UNSAFE_FILENAME_CHARS = new RegExp('[^\\p{L}\\p{N}_-]+', 'gu')

function fileName(name: string): string {
    return (name.replace(UNSAFE_FILENAME_CHARS, '-').replace(/^-+|-+$/g, '') || 'preset') + '.json'
}

export default function KbmSettings() {
    const { t } = useTranslation()
    const { settings, setSettings } = useSettings()
    const layout = useKeyboardLayout()
    const userPresets = React.useMemo(() => sanitizeUserPresets(settings.input_kbm_presets), [settings.input_kbm_presets])
    const presets = React.useMemo(() => allPresets(userPresets), [userPresets])
    const defaultId = findPreset(settings.input_kbm_default_preset, userPresets)?.id ?? DEFAULT_PRESET_ID
    const [selectedId, setSelectedId] = React.useState<string>(defaultId)
    const selected = findPreset(selectedId, userPresets) ?? findPreset(defaultId, userPresets) as KbmPreset
    const [message, setMessage] = React.useState('')
    const [newControl, setNewControl] = React.useState<PadControl>('A')
    const [comboControl, setComboControl] = React.useState<PadControl | ''>('')
    const [capturing, setCapturing] = React.useState(false)
    const importRef = React.useRef<HTMLInputElement>(null)

    const saveUserPresets = (list: KbmPreset[], extra: Record<string, unknown> = {}) => {
        setSettings({ ...settings, input_kbm_presets: list, ...extra })
    }

    const updateSelected = (patch: Partial<KbmPreset>) => {
        if (selected.builtIn) {
            return
        }
        const next = sanitizePreset({ ...selected, ...patch }, selected.id)
        if (next) {
            saveUserPresets(userPresets.map((entry) => entry.id === selected.id ? next : entry))
        }
    }

    const makeCopy = () => {
        if (userPresets.length >= MAX_USER_PRESETS) {
            setMessage(t('settings.kbm.tooManyPresets', { count: MAX_USER_PRESETS }))
            return
        }
        const copy = copyPreset(selected, t('settings.kbm.copyName', { name: presetName(selected, t) }).slice(0, MAX_PRESET_NAME))
        saveUserPresets([...userPresets, copy])
        setSelectedId(copy.id)
        setMessage('')
    }

    const renameSelected = async () => {
        const name = await askText(t('settings.kbm.renamePrompt'), t('settings.kbm.rename'), selected.name, MAX_PRESET_NAME)
        if (name !== null && name.trim() !== '') {
            updateSelected({ name: name.trim() })
        }
    }

    const deleteSelected = async () => {
        if (selected.builtIn || !(await askConfirm(t('settings.kbm.deleteConfirm', { name: selected.name }), t('settings.kbm.delete')))) {
            return
        }
        // Remembered choices and the default fall back to the built-in presets once the preset is gone
        saveUserPresets(userPresets.filter((entry) => entry.id !== selected.id), settings.input_kbm_default_preset === selected.id ? { input_kbm_default_preset: DEFAULT_PRESET_ID } : {})
        setSelectedId(DEFAULT_PRESET_ID)
    }

    const resetSelected = async () => {
        if (selected.builtIn || !(await askConfirm(t('settings.kbm.resetConfirm', { name: selected.name }), t('settings.kbm.reset')))) {
            return
        }
        const base = (selected.genre ? getBuiltinPreset('builtin:' + selected.genre) : undefined) ?? (getBuiltinPreset(DEFAULT_PRESET_ID) as KbmPreset)
        const { id: _id, name: _name, builtIn: _builtIn, ...values } = base
        updateSelected(values)
    }

    const importFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) {
            return
        }
        if (userPresets.length >= MAX_USER_PRESETS) {
            setMessage(t('settings.kbm.tooManyPresets', { count: MAX_USER_PRESETS }))
            return
        }
        const preset = file.size <= 256 * 1024 ? importPreset(await file.text()) : undefined
        if (!preset) {
            setMessage(t('settings.kbm.importFailed'))
            return
        }
        saveUserPresets([...userPresets, preset])
        setSelectedId(preset.id)
        setMessage(t('settings.kbm.imported', { name: preset.name }))
    }

    const addBinding = (code: string) => {
        setCapturing(false)
        if (selected.builtIn || code === 'Escape') {
            return
        }
        const controls = [newControl, ...(comboControl && comboControl !== newControl ? [comboControl] : [])].slice(0, MAX_CONTROLS_PER_KEY)
        updateSelected({ bindings: { ...selected.bindings, [code]: controls } })
    }

    const removeBinding = (code: string) => {
        const bindings = { ...selected.bindings }
        delete bindings[code]
        updateSelected({ bindings })
    }

    const captureProps = capturing ? {
        onKeyDown: (e: React.KeyboardEvent) => {
            e.preventDefault()
            e.stopPropagation()
            addBinding(e.code)
        },
        onMouseDown: (e: React.MouseEvent) => {
            e.preventDefault()
            addBinding(mouseButtonCode(e.button))
        },
        onWheel: (e: React.WheelEvent) => addBinding(wheelCode(e.deltaY)),
        onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
        onBlur: () => setCapturing(false),
    } : {
        onClick: () => setCapturing(true),
    }

    const locked = selected.builtIn
    const bindingEntries = Object.entries(selected.bindings)

    return (
        <div id="settings_kbm">
            <h1>{t('settings.kbm.title')}</h1>

            <p>
                <label>{t('settings.kbm.mouse')}</label>
                <span style={{ minWidth: 0 }}>
                    <input type="checkbox" aria-label={t('settings.kbm.mouse')} checked={settings.input_kbm_mouse === true} onChange={() => setSettings({ ...settings, input_kbm_mouse: settings.input_kbm_mouse !== true })} />
                </span><br />
                <small>{t('settings.kbm.mouseDescription')}</small>
            </p>

            <p hidden={settings.input_kbm_mouse !== true}>
                <label htmlFor="setting-kbm-sensitivity">{t('settings.kbm.sensitivity')}</label>
                <input id="setting-kbm-sensitivity" type="range" min="1" max="100" step="1" value={clampMouseSensitivity(settings.input_kbm_mouse_sensitivity)} onChange={(e) => setSettings({ ...settings, input_kbm_mouse_sensitivity: clampMouseSensitivity(Number(e.target.value)) })} />
                ({clampMouseSensitivity(settings.input_kbm_mouse_sensitivity)})
            </p>

            <p hidden={settings.input_kbm_mouse !== true}>
                <label>{t('settings.kbm.invertY')}</label>
                <span style={{ minWidth: 0 }}>
                    <input type="checkbox" aria-label={t('settings.kbm.invertY')} checked={settings.input_kbm_invert_y === true} onChange={() => setSettings({ ...settings, input_kbm_invert_y: settings.input_kbm_invert_y !== true })} />
                </span>
            </p>

            <p>
                <label>{t('settings.kbm.autoSelect')}</label>
                <span style={{ minWidth: 0 }}>
                    <input type="checkbox" aria-label={t('settings.kbm.autoSelect')} checked={settings.input_kbm_autoselect !== false} onChange={() => setSettings({ ...settings, input_kbm_autoselect: settings.input_kbm_autoselect === false })} />
                </span><br />
                <small>{t('settings.kbm.autoSelectDescription')}</small>
            </p>

            <p>
                <label>{t('settings.kbm.nativeHint')}</label>
                <span style={{ minWidth: 0 }}>
                    <input type="checkbox" aria-label={t('settings.kbm.nativeHint')} checked={settings.input_kbm_native_hint !== false} onChange={() => setSettings({ ...settings, input_kbm_native_hint: settings.input_kbm_native_hint === false })} />
                </span><br />
                <small>{t('settings.kbm.nativeHintDescription')}</small>
            </p>

            <p>
                <small>{t('settings.kbm.hotkeys')}</small>
            </p>

            <h2>{t('settings.kbm.presets')}</h2>
            <p>
                <label htmlFor="setting-kbm-preset">{t('settings.kbm.preset')}</label>
                <select id="setting-kbm-preset" value={selected.id} onChange={(e) => {
                    setSelectedId(e.target.value)
                    setMessage('')
                }}>
                    {presets.map((entry) => (
                        <option key={entry.id} value={entry.id}>{presetName(entry, t)}{entry.builtIn ? ' · ' + t('settings.kbm.builtIn') : ''}</option>
                    ))}
                </select>
            </p>

            <p style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <Button className="btn-small" label={selected.id === defaultId ? t('settings.kbm.isDefault') : t('settings.kbm.makeDefault')} disabled={selected.id === defaultId} onClick={() => setSettings({ ...settings, input_kbm_default_preset: selected.id })}></Button>
                <Button className="btn-small" label={t('settings.kbm.makeCopy')} onClick={makeCopy}></Button>
                {!locked ? <Button className="btn-small" label={t('settings.kbm.rename')} onClick={renameSelected}></Button> : null}
                {!locked ? <Button className="btn-small" label={t('settings.kbm.reset')} onClick={resetSelected}></Button> : null}
                {!locked ? <Button className="btn-small" label={t('settings.kbm.delete')} onClick={deleteSelected}></Button> : null}
                <Button className="btn-small" label={t('settings.kbm.export')} onClick={() => downloadText(fileName(presetName(selected, t)), exportPreset({ ...selected, name: presetName(selected, t) }))}></Button>
                <Button className="btn-small" label={t('settings.kbm.import')} onClick={() => importRef.current?.click()}></Button>
                <input ref={importRef} type="file" accept="application/json,.json" hidden onChange={importFile} />
            </p>
            {locked ? <p><small>{t('settings.kbm.builtInLocked')}</small></p> : null}
            {message ? <p role="status"><small>{message}</small></p> : null}

            <p>
                <label htmlFor="setting-kbm-mouse-mode">{t('settings.kbm.mouseMode')}</label>
                <select id="setting-kbm-mouse-mode" value={selected.mouseMode} disabled={locked} onChange={(e) => updateSelected({ mouseMode: e.target.value as MouseMode })}>
                    {MOUSE_MODES.map((mode) => <option key={mode} value={mode}>{t('settings.kbm.mouseModes.' + mode)}</option>)}
                </select>
            </p>

            {SLIDERS.map(({ field, min, max, step, clamp, unit }) => (
                <p key={field}>
                    <label htmlFor={'setting-kbm-' + field}>{t('settings.kbm.fields.' + field)}</label>
                    <input id={'setting-kbm-' + field} type="range" min={min} max={max} step={step} value={selected[field]} disabled={locked} onChange={(e) => updateSelected({ [field]: clamp(Number(e.target.value)) })} />
                    ({selected[field]}{unit})<br />
                    <small>{t('settings.kbm.fieldHelp.' + field)}</small>
                </p>
            ))}

            <h2>{t('settings.kbm.bindings')}</h2>
            <div role="table" aria-label={t('settings.kbm.bindings')}>
                {bindingEntries.map(([code, controls]) => (
                    <p key={code} role="row" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span role="cell" style={{ minWidth: 120 }}><bdi>{keyLabel(code, layout, t)}</bdi></span>
                        <span role="cell" style={{ flex: 1 }}><bdi>{controls.map((control) => controlLabel(control, t)).join(' + ')}</bdi></span>
                        {!locked ? <Button className="btn-small" label={t('settings.kbm.remove')} onClick={() => removeBinding(code)}></Button> : null}
                    </p>
                ))}
            </div>

            {!locked ? (
                <p style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                    <select aria-label={t('settings.kbm.control')} value={newControl} onChange={(e) => setNewControl(e.target.value as PadControl)}>
                        {PAD_CONTROLS.map((control) => <option key={control} value={control}>{controlLabel(control, t)}</option>)}
                    </select>
                    <select aria-label={t('settings.kbm.comboControl')} value={comboControl} onChange={(e) => setComboControl(e.target.value as PadControl | '')}>
                        <option value="">{t('settings.kbm.noCombo')}</option>
                        {PAD_CONTROLS.map((control) => <option key={control} value={control}>+ {controlLabel(control, t)}</option>)}
                    </select>
                    <button type="button" className="btn btn-small" {...captureProps}>
                        {capturing ? t('settings.kbm.pressKey') : t('settings.kbm.addBinding')}
                    </button>
                </p>
            ) : null}
            {!locked ? <p><small>{t('settings.kbm.bindingHelp')}</small></p> : null}
        </div>
    )
}
