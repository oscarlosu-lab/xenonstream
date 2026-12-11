import React from 'react'
import { useRouter } from 'next/router'
import { useTranslation } from 'react-i18next'
import Ipc from '../../lib/ipc'
import { useSettings } from '../../context/userContext'
import useGamepadNavigation from '../../lib/use-gamepad-navigation'
import { isKbmHotkey, VirtualPadSession } from '../../lib/virtualpadruntime'
import { bindingRows, presetName, useKeyboardLayout } from '../../lib/kbmlabels'
import {
    allPresets,
    isKeysOnlyPreset,
    presetToPadConfig,
    rememberPresetChoice,
    sanitizeNativeTitles,
    sanitizeTitlePresets,
    sanitizeUserPresets,
    selectPreset,
    streamFromServerId,
} from '../../../shared/kbmPresets'
import { clampMouseSensitivity } from '../../../shared/virtualPad'

// Keyboard to Gamepad during a stream: feeds the keys and the mouse into the controller, picks the preset, and shows
// the bindings overlay (Ctrl+Shift+K: hold to look, tap to pin), the preset switch (Ctrl+.) and the one-time hints.

const HOLD_TAP_MS = 250
const TOAST_MS = 1800
const HINT_MS = 6000
const NATIVE_HINT_MS = 15000

const panelStyle: React.CSSProperties = {
    position: 'fixed',
    zIndex: 101,
    color: '#f3f4f6',
    background: 'rgba(10, 12, 16, 0.86)',
    border: '1px solid rgba(255, 255, 255, 0.12)',
    borderRadius: 8,
    textShadow: '0 2px 6px rgba(0, 0, 0, 0.9)',
    fontFamily: 'Consolas, "Cascadia Mono", monospace',
}

interface KbmLayerProps {
    xPlayer: any
    streamMenuOpen: boolean
}

export default function KbmLayer({ xPlayer, streamMenuOpen }: KbmLayerProps) {
    const { t, i18n } = useTranslation()
    const { settings, setSettings } = useSettings()
    const settingsRef = React.useRef(settings)
    settingsRef.current = settings
    const router = useRouter()
    const stream = React.useMemo(() => streamFromServerId(router.query.serverid), [router.query.serverid])
    const layout = useKeyboardLayout()
    const dir = i18n.dir(i18n.language)

    // Keyboard to Gamepad is the mode the player was started with (not native mouse and keyboard, not the new gamepad mode)
    const enabled = xPlayer?._config?.input_legacykeyboard === true

    const sessionRef = React.useRef<VirtualPadSession | null>(null)
    const [session, setSession] = React.useState<VirtualPadSession | null>(null)
    const [categories, setCategories] = React.useState<string[] | undefined>(undefined)
    const [overlay, setOverlay] = React.useState<'hidden' | 'held' | 'pinned'>('hidden')
    const overlayRef = React.useRef(overlay)
    overlayRef.current = overlay
    const heldSince = React.useRef(0)
    const [toast, setToast] = React.useState<{ text: string; ms: number } | null>(null)
    const [nativeHint, setNativeHint] = React.useState<'hidden' | 'offer' | 'saved'>('hidden')

    // Store categories of a cloud game, for the preset by genre
    React.useEffect(() => {
        if (stream.type !== 'cloud' || !stream.titleId) {
            return
        }
        let cancelled = false
        Ipc.send('xCloud', 'getTitle', { titleId: stream.titleId }).then((title: any) => {
            if (!cancelled) {
                setCategories(Array.isArray(title?.categories) ? title.categories : [])
            }
        }).catch(() => {
            if (!cancelled) {
                setCategories([])
            }
        })
        return () => {
            cancelled = true
        }
    }, [stream.type, stream.titleId])

    const userPresets = React.useMemo(() => sanitizeUserPresets(settings.input_kbm_presets), [settings.input_kbm_presets])
    const titlePresets = React.useMemo(() => sanitizeTitlePresets(settings.input_kbm_title_presets), [settings.input_kbm_title_presets])
    const selection = React.useMemo(() => selectPreset({ ...stream, categories }, {
        userPresets,
        defaultPresetId: settings.input_kbm_default_preset,
        titlePresets,
        remotePresetId: settings.input_kbm_remote_preset,
        autoSelect: settings.input_kbm_autoselect !== false,
    }), [stream, categories, userPresets, titlePresets, settings.input_kbm_default_preset, settings.input_kbm_remote_preset, settings.input_kbm_autoselect])
    const preset = selection.preset
    const presets = React.useMemo(() => allPresets(userPresets), [userPresets])

    const mouseSettings = React.useMemo(() => ({
        enabled: settings.input_kbm_mouse === true,
        sensitivity: clampMouseSensitivity(settings.input_kbm_mouse_sensitivity),
        invertY: settings.input_kbm_invert_y === true,
    }), [settings.input_kbm_mouse, settings.input_kbm_mouse_sensitivity, settings.input_kbm_invert_y])

    // The session lives as long as the player
    React.useEffect(() => {
        if (!enabled || !xPlayer) {
            return
        }
        const created = new VirtualPadSession(xPlayer, {
            holder: () => document.getElementById('streamComponentHolder'),
        })
        created.start()
        sessionRef.current = created
        setSession(created)
        return () => {
            created.stop()
            sessionRef.current = null
            setSession(null)
        }
    }, [xPlayer, enabled])

    // A new preset or mouse setting releases everything held
    const configKey = JSON.stringify([preset, mouseSettings])
    React.useEffect(() => {
        session?.setConfig(presetToPadConfig(preset, mouseSettings))
        // configKey covers preset and mouseSettings by value
    }, [session, configKey])

    // Nothing is sent while the stream menu or the pinned overlay is open
    React.useEffect(() => {
        session?.setSuspended(streamMenuOpen || overlay === 'pinned')
    }, [session, streamMenuOpen, overlay])

    const choosePreset = React.useCallback((id: string) => {
        const current = settingsRef.current
        const remembered = rememberPresetChoice(stream, id, sanitizeTitlePresets(current.input_kbm_title_presets))
        setSettings({
            ...current,
            input_kbm_title_presets: remembered.titlePresets,
            ...(remembered.remotePresetId !== undefined ? { input_kbm_remote_preset: remembered.remotePresetId } : {}),
        })
    }, [stream, setSettings])

    const showToast = React.useCallback((text: string, ms = TOAST_MS) => {
        setToast({ text, ms })
    }, [])
    React.useEffect(() => {
        if (toast === null) {
            return
        }
        const timer = setTimeout(() => setToast(null), toast.ms)
        return () => clearTimeout(timer)
    }, [toast])

    // Hotkeys
    const presetRef = React.useRef(preset)
    presetRef.current = preset
    const presetsRef = React.useRef(presets)
    presetsRef.current = presets
    React.useEffect(() => {
        if (!enabled) {
            return
        }
        const onKeyDown = (e: KeyboardEvent) => {
            const hotkey = isKbmHotkey(e)
            if (overlayRef.current === 'pinned' && e.code === 'Escape') {
                e.preventDefault()
                setOverlay('hidden')
                return
            }
            if (!hotkey) {
                return
            }
            e.preventDefault()
            if (e.repeat) {
                return
            }
            if (hotkey === 'overlay') {
                if (overlayRef.current === 'hidden') {
                    heldSince.current = performance.now()
                    setOverlay('held')
                } else {
                    setOverlay('hidden')
                }
                return
            }
            const list = presetsRef.current
            const index = list.findIndex((entry) => entry.id === presetRef.current.id)
            const next = list[(index + 1) % list.length]
            choosePreset(next.id)
            showToast(t('streamWindow.kbm.presetToast', { name: presetName(next, t) }))
        }
        const onKeyUp = (e: KeyboardEvent) => {
            if (overlayRef.current !== 'held') {
                return
            }
            if (e.code === 'KeyK' || e.key === 'Control' || e.key === 'Shift' || e.key === 'Meta') {
                setOverlay(performance.now() - heldSince.current < HOLD_TAP_MS ? 'pinned' : 'hidden')
            }
        }
        window.addEventListener('keydown', onKeyDown, true)
        window.addEventListener('keyup', onKeyUp, true)
        return () => {
            window.removeEventListener('keydown', onKeyDown, true)
            window.removeEventListener('keyup', onKeyUp, true)
        }
    }, [enabled, choosePreset, showToast, t])

    // A preset with the keys only leaves the mouse free: say so once, at the first click on the stream
    React.useEffect(() => {
        if (!enabled || !mouseSettings.enabled || !isKeysOnlyPreset(preset) || settings.input_kbm_keys_hint_shown === true) {
            return
        }
        const onMouseDown = (e: MouseEvent) => {
            const holder = document.getElementById('streamComponentHolder')
            if (!holder || !(e.target instanceof Node) || !holder.contains(e.target)) {
                return
            }
            showToast(t('streamWindow.kbm.keysOnlyHint', { name: presetName(preset, t) }), HINT_MS)
            setSettings({ ...settingsRef.current, input_kbm_keys_hint_shown: true })
        }
        document.addEventListener('mousedown', onMouseDown, true)
        return () => document.removeEventListener('mousedown', onMouseDown, true)
    }, [enabled, mouseSettings.enabled, preset, settings.input_kbm_keys_hint_shown, setSettings, showToast, t])

    // A cloud game that supports a mouse and keyboard itself: offer it once per game
    React.useEffect(() => {
        if (!enabled || stream.type !== 'cloud' || !stream.titleId || settings.input_kbm_native_hint === false) {
            return
        }
        if (sanitizeNativeTitles(settingsRef.current.input_kbm_native_titles)[stream.titleId] !== undefined) {
            return
        }
        let cancelled = false
        Ipc.send('xCloud', 'supportsMouseKeyboard', { titleId: stream.titleId }).then((supported: unknown) => {
            if (!cancelled && supported === true) {
                setNativeHint('offer')
            }
        }).catch(() => {
            // No hint
        })
        return () => {
            cancelled = true
        }
    }, [enabled, stream.type, stream.titleId, settings.input_kbm_native_hint])
    React.useEffect(() => {
        if (nativeHint === 'hidden') {
            return
        }
        const timer = setTimeout(() => setNativeHint('hidden'), NATIVE_HINT_MS)
        return () => clearTimeout(timer)
    }, [nativeHint])

    const saveNativeChoice = (choice: 'native' | 'virtual') => {
        if (!stream.titleId) {
            return
        }
        const current = settingsRef.current
        setSettings({
            ...current,
            input_kbm_native_titles: { ...sanitizeNativeTitles(current.input_kbm_native_titles), [stream.titleId]: choice },
        })
        setNativeHint(choice === 'native' ? 'saved' : 'hidden')
    }

    const closeOverlay = React.useCallback(() => setOverlay('hidden'), [])
    useGamepadNavigation(overlay === 'pinned', { onBack: closeOverlay })

    if (!enabled) {
        return null
    }

    const sourceKey = 'streamWindow.kbm.source.' + selection.source
    const rows = overlay !== 'hidden' ? bindingRows(preset.bindings, layout, t) : []

    return (
        <React.Fragment>
            { overlay !== 'hidden' ? (
                <div
                    id="component_streamcomponent_kbm_overlay"
                    dir={dir}
                    role="dialog"
                    aria-label={t('streamWindow.kbm.overlayTitle')}
                    style={{ ...panelStyle, top: 24, insetInlineStart: 24, maxWidth: 'min(720px, calc(100vw - 48px))', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto', padding: '14px 18px', fontSize: 14 }}
                >
                    <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 2 }}>{presetName(preset, t)}</div>
                    <div style={{ opacity: 0.75, marginBottom: 10 }}>
                        {t(sourceKey)} · {mouseSettings.enabled && preset.mouseMode !== 'off' ? t('settings.kbm.mouseModes.' + preset.mouseMode) : t('settings.kbm.mouseModes.off')}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', columnGap: 18, rowGap: 2 }}>
                        { rows.map((row) => (
                            <div key={row.code} style={{ display: 'flex', gap: 8, whiteSpace: 'nowrap' }}>
                                <span style={{ color: '#4ade80', minWidth: 72 }}><bdi>{row.key}</bdi></span>
                                <span><bdi>{row.action}</bdi></span>
                            </div>
                        )) }
                    </div>
                    { overlay === 'pinned' ? (
                        <div style={{ marginTop: 12 }}>
                            <div style={{ opacity: 0.75, marginBottom: 6 }}>{t('streamWindow.kbm.pickPreset')}</div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                { presets.map((entry) => (
                                    <button
                                        key={entry.id}
                                        type="button"
                                        className={entry.id === preset.id ? 'btn btn-primary' : 'btn'}
                                        aria-pressed={entry.id === preset.id}
                                        onClick={() => choosePreset(entry.id)}
                                    >
                                        {presetName(entry, t)}
                                    </button>
                                )) }
                            </div>
                            <div style={{ opacity: 0.6, marginTop: 8 }}>{t('streamWindow.kbm.overlayClose')}</div>
                        </div>
                    ) : (
                        <div style={{ opacity: 0.6, marginTop: 8 }}>{t('streamWindow.kbm.overlayTapHint')}</div>
                    ) }
                </div>
            ) : null }

            { toast !== null ? (
                <div role="status" dir={dir} style={{ ...panelStyle, bottom: 96, left: '50%', transform: 'translateX(-50%)', padding: '8px 14px', fontSize: 16, maxWidth: 'calc(100vw - 48px)' }}>
                    {toast.text}
                </div>
            ) : null }

            { nativeHint !== 'hidden' ? (
                <div role="status" dir={dir} style={{ ...panelStyle, top: 16, left: '50%', transform: 'translateX(-50%)', padding: '8px 12px', fontSize: 14, display: 'flex', alignItems: 'center', gap: 10, maxWidth: 'calc(100vw - 32px)' }}>
                    <span>{nativeHint === 'saved' ? t('streamWindow.kbm.nativeSaved') : t('streamWindow.kbm.nativeHint')}</span>
                    { nativeHint === 'offer' ? (
                        <React.Fragment>
                            <button type="button" className="btn btn-primary" onClick={() => saveNativeChoice('native')}>{t('streamWindow.kbm.nativeSwitch')}</button>
                            <button type="button" className="btn" onClick={() => saveNativeChoice('virtual')}>{t('streamWindow.kbm.nativeKeep')}</button>
                        </React.Fragment>
                    ) : null }
                    <button type="button" className="btn" aria-label={t('streamWindow.kbm.dismiss')} onClick={() => setNativeHint('hidden')}>
                        <i className="fa-solid fa-xmark"></i>
                    </button>
                </div>
            ) : null }
        </React.Fragment>
    )
}
