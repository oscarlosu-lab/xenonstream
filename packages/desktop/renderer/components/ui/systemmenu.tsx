import React from 'react'
import { useRouter } from 'next/router'
import { useTranslation } from 'react-i18next'
import Button from './button'
import NetworkSummary from './networkSummary'
import type { SharedStreamStatsSnapshot } from '../../lib/streamStats'
import Ipc from '../../lib/ipc'
import { useSettings } from '../../context/userContext'
import { useLanguage } from '../../context/languageContext'
import i18n from '../../lib/i18n'
import { resolveSystemLanguage } from '../../../shared/languageMigration'
import {
    clampMenuShortcutHoldMs,
    GamepadMenuShortcutPreset,
    normalizeMenuShortcutPreset,
} from '../../../shared/gamepadShortcut'
import {
    clampGyroAntiDeadzone,
    clampGyroSensitivity,
    normalizeGyroActivation,
    normalizeGyroMode,
    normalizeGyroYawAxis,
} from '../../../shared/gyroProcessor'
import { normalizeUpscalerMode } from '../../../lib/videoUpscaler'
import { normalizeHdrMode } from '../../../lib/videoHdr'
import { normalizeFramePacingMode } from '../../../lib/framePacer'

export interface SystemMenuOverlayProps {
    open: boolean
    mode: 'app' | 'stream'
    onClose: () => void
    streamStats?: SharedStreamStatsSnapshot
    onXboxGuide?: () => void
    onToggleGamebar?: () => void
    volume?: number
    onVolumeChange?: (value: number) => void
    micStatus?: boolean
    onToggleMic?: () => void
    fpsOverlayVisible?: boolean
    onToggleFpsOverlay?: () => void
    videoHidden?: boolean
    onToggleHideScreen?: () => void
    onTakeScreenshot?: () => void
    debugVisible?: boolean
    onToggleDebug?: () => void
    onDisconnect?: () => void
    onEndStreamDirect?: () => void
}

function getShortcutLabel(preset: GamepadMenuShortcutPreset, t: (k: string, d: string) => string): string {
    switch (preset) {
        case 'lb_rb_menu':
            return t('settings.input.menuShortcutPresetLbRbMenu', 'LB + RB + Menu')
        case 'view_menu':
            return t('settings.input.menuShortcutPresetViewMenu', 'View + Menu (Start + Select)')
        case 'lb_rb_view':
            return t('settings.input.menuShortcutPresetLbRbView', 'LB + RB + View')
        case 'ls_rs':
            return t('settings.input.menuShortcutPresetLsRs', 'LS + RS (L3 + R3)')
        case 'disabled':
        default:
            return t('settings.input.menuShortcutPresetDisabled', 'Disabled')
    }
}

export default function SystemMenuOverlay(props: SystemMenuOverlayProps) {
    const { open, mode, onClose } = props
    const { t } = useTranslation()
    const router = useRouter()
    const { settings, setSettings } = useSettings()
    const { setLanguage } = useLanguage()
    const [confirmQuit, setConfirmQuit] = React.useState(false)
    const [confirmEndStream, setConfirmEndStream] = React.useState(false)

    React.useEffect(() => {
        if (!open) {
            setConfirmQuit(false)
            setConfirmEndStream(false)
            return
        }
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                onClose()
            }
        }
        const onGamepadBack = () => onClose()
        window.addEventListener('keydown', onKeyDown, true)
        window.addEventListener('xenonstream:gamepad-back', onGamepadBack)
        return () => {
            window.removeEventListener('keydown', onKeyDown, true)
            window.removeEventListener('xenonstream:gamepad-back', onGamepadBack)
        }
    }, [open, onClose])

    if (!open) {
        return null
    }

    const shortcutPreset = normalizeMenuShortcutPreset(settings.input_menu_shortcut)
    const holdMs = clampMenuShortcutHoldMs(settings.input_menu_shortcut_hold_ms)
    const shortcutText = shortcutPreset === 'disabled'
        ? getShortcutLabel('disabled', t)
        : `${getShortcutLabel(shortcutPreset, t)} · ${holdMs} ms`

    const navigateTo = (path: string) => {
        onClose()
        void router.push(path)
    }

    const toggleQuickLanguage = () => {
        const resources = i18n.options.resources || {}
        const available = Object.keys(resources)
        const systemLangs = typeof navigator !== 'undefined'
            ? ((navigator.languages || [navigator.language]) as string[])
            : []
        const systemLang = resolveSystemLanguage(available, systemLangs, 'es-ES')
        const targetSystem = systemLang === 'en-US' ? 'es-ES' : systemLang
        const current = settings.language || i18n.language || 'en-US'
        const nextLang = current === 'en-US' ? targetSystem : 'en-US'
        setLanguage(nextLang)
        void i18n.changeLanguage(nextLang)
        setSettings({ ...settings, language: nextLang })
    }

    const isWebUI = typeof window !== 'undefined' && Boolean(window.XenonStream?.isWebUI?.())

    const activeUpscaler = normalizeUpscalerMode(settings.video_upscaler, settings.clarity_boost_strength)
    const activeHdr = normalizeHdrMode(settings.video_hdr_mode)
    const activePacing = normalizeFramePacingMode(settings.video_frame_pacing)
    const activeGyroMode = normalizeGyroMode(settings.input_gyro_mode)
    const activeGyroActivation = normalizeGyroActivation(settings.input_gyro_activation)
    const activeGyroYawAxis = normalizeGyroYawAxis(settings.input_gyro_yaw_axis)
    const activeGyroSwapAxes = Boolean(settings.input_gyro_swap_axes)
    const activeGyroAntiDeadzone = clampGyroAntiDeadzone(settings.input_gyro_anti_deadzone)
    const activeGyroSens = clampGyroSensitivity(settings.input_gyro_sensitivity)

    return (
        <div
            id="xenonstream_system_menu"
            role="dialog"
            aria-modal="true"
            aria-label={t('systemMenu.title', 'XenonStream System Menu')}
            onMouseDown={(e) => {
                if (e.target === e.currentTarget) {
                    onClose()
                }
            }}
        >
            <div id="xenonstream_system_menu_panel">
                <div className="xs-sysmenu-header">
                    <div className="xs-sysmenu-title-group">
                        <h2>{t('systemMenu.title', 'XenonStream System Menu')}</h2>
                        <span className="xs-sysmenu-shortcut-badge">
                            {t('systemMenu.shortcutHint', 'Shortcut')}: {shortcutText}
                        </span>
                    </div>
                    <Button
                        id="xenonstream_system_menu_close"
                        label={mode === 'stream' ? t('systemMenu.resumeStreamBtn', 'Resume') : t('systemMenu.closeBtn', 'Close')}
                        className="btn-primary"
                        initialFocus={true}
                        dataGamepadCancel={true}
                        onClick={onClose}
                    />
                </div>

                {mode === 'app' ? (
                    <React.Fragment>
                        <div className="xs-sysmenu-section">
                            <h3>{t('systemMenu.quickNavTitle', 'Navigation')}</h3>
                            <div className="xs-sysmenu-grid">
                                <Button label={settings.ui_classic_layout === true ? t('header.myConsoles') : t('page.home.title')} onClick={() => navigateTo('/home')} />
                                <Button label={t('header.xCloudLibrary')} onClick={() => navigateTo('/xcloud/library')} />
                                <Button label={t('settings.sidebar.about')} onClick={() => navigateTo('/settings/home')} />
                                <Button label={t('settings.sidebar.streaming')} onClick={() => navigateTo('/settings/streaming')} />
                                <Button label={t('settings.sidebar.input')} onClick={() => navigateTo('/settings/input')} />
                                <Button label={t('settings.sidebar.videoAudio')} onClick={() => navigateTo('/settings/video')} />
                                <Button
                                    id="xenonstream_system_menu_lang_toggle"
                                    label={t('settings.about.quickToggleLanguage', 'EN ↔ System')}
                                    onClick={toggleQuickLanguage}
                                />
                            </div>
                        </div>

                        {!isWebUI ? (
                            <div className="xs-sysmenu-footer">
                                <Button
                                    id="xenonstream_system_menu_quit"
                                    className="btn-cancel"
                                    label={confirmQuit ? t('systemMenu.confirmQuitBtn', 'Confirm Quit') : t('systemMenu.quitAppBtn', 'Quit XenonStream')}
                                    onClick={() => {
                                        if (!confirmQuit) {
                                            setConfirmQuit(true)
                                        } else {
                                            void Ipc.send('app', 'quit')
                                        }
                                    }}
                                />
                            </div>
                        ) : null}
                    </React.Fragment>
                ) : (
                    <React.Fragment>
                        <div className="xs-sysmenu-section">
                            <h3>{t('systemMenu.quickStreamTitle', 'Stream Controls')}</h3>
                            <div className="xs-sysmenu-grid">
                                <Button
                                    label={t('systemMenu.xboxGuideBtn', 'Xbox Guide (Nexus)')}
                                    className="btn-primary"
                                    onClick={() => {
                                        props.onXboxGuide?.()
                                        onClose()
                                    }}
                                />
                                <Button
                                    label={t('systemMenu.toggleToolbarBtn', 'Toggle Top Bar')}
                                    onClick={() => {
                                        props.onToggleGamebar?.()
                                        onClose()
                                    }}
                                />
                                <Button
                                    label={props.micStatus ? t('streamWindow.disableMic') : t('streamWindow.enableMic')}
                                    className={props.micStatus ? 'btn-primary' : 'btn'}
                                    onClick={() => props.onToggleMic?.()}
                                />
                                <Button
                                    label={t('streamWindow.screenshotTitle')}
                                    onClick={() => {
                                        props.onTakeScreenshot?.()
                                        onClose()
                                    }}
                                />
                                <Button
                                    label={t('streamWindow.fpsOverlayTitle')}
                                    className={props.fpsOverlayVisible ? 'btn-primary' : 'btn'}
                                    onClick={() => props.onToggleFpsOverlay?.()}
                                />
                                <Button
                                    label={t('streamWindow.toggleVideoTitle')}
                                    className={props.videoHidden ? 'btn-primary' : 'btn'}
                                    onClick={() => props.onToggleHideScreen?.()}
                                />
                                <Button
                                    label={t('streamWindow.debugTitle')}
                                    className={props.debugVisible ? 'btn-primary' : 'btn'}
                                    onClick={() => props.onToggleDebug?.()}
                                />
                            </div>
                        </div>

                        <NetworkSummary snapshot={props.streamStats} />

                        <div className="xs-sysmenu-section">
                            <h3>{t('systemMenu.quickVideoTitle', 'Audio & Video Pipeline')}</h3>
                            <div className="xs-sysmenu-controls">
                                {typeof props.volume === 'number' && props.onVolumeChange ? (
                                    <div className="xs-sysmenu-row">
                                        <label htmlFor="sysmenu_volume">{t('settings.videoAudio.audioTitle')} ({Math.round(props.volume * 100)}%)</label>
                                        <input
                                            id="sysmenu_volume"
                                            type="range"
                                            min={0}
                                            max={1}
                                            step={0.05}
                                            value={props.volume}
                                            onChange={(e) => props.onVolumeChange?.(parseFloat(e.target.value))}
                                        />
                                    </div>
                                ) : null}
                                <div className="xs-sysmenu-row">
                                    <label htmlFor="sysmenu_upscaler">{t('settings.videoAudio.upscalerLabel', 'Video Upscaler')}</label>
                                    <select
                                        id="sysmenu_upscaler"
                                        value={activeUpscaler}
                                        onChange={(e) => setSettings({ ...settings, video_upscaler: e.target.value })}
                                    >
                                        <option value="off">{t('settings.videoAudio.upscalerModeOff', 'Off (Native)')}</option>
                                        <option value="rtx_vsr">{t('settings.videoAudio.upscalerModeRtxVsr', 'RTX VSR / Intel VSR Passthrough')}</option>
                                        <option value="clarity">{t('settings.videoAudio.upscalerModeClarity', 'Clarity Boost (CSS/SVG)')}</option>
                                        <option value="cas">{t('settings.videoAudio.upscalerModeCas', 'AMD FidelityFX CAS (WebGL2)')}</option>
                                        <option value="fsr1">{t('settings.videoAudio.upscalerModeFsr1', 'AMD FSR 1.0 — EASU + RCAS (WebGL2)')}</option>
                                    </select>
                                </div>
                                <div className="xs-sysmenu-row">
                                    <label htmlFor="sysmenu_hdr">{t('settings.videoAudio.hdrLabel', 'HDR Output')}</label>
                                    <select
                                        id="sysmenu_hdr"
                                        value={activeHdr}
                                        onChange={(e) => setSettings({ ...settings, video_hdr_mode: normalizeHdrMode(e.target.value) })}
                                    >
                                        <option value="off">{t('settings.videoAudio.hdrOff', 'Off')}</option>
                                        <option value="auto">{t('settings.videoAudio.hdrAuto', 'Auto (Native / Pseudo)')}</option>
                                        <option value="pseudo">{t('settings.videoAudio.hdrPseudo', 'Pseudo-HDR (SDR / OLED)')}</option>
                                        <option value="native">{t('settings.videoAudio.hdrNative', 'Native HDR (scRGB)')}</option>
                                    </select>
                                </div>
                                <div className="xs-sysmenu-row">
                                    <label htmlFor="sysmenu_pacing">{t('settings.videoAudio.framePacingLabel', 'Frame Pacing')}</label>
                                    <select
                                        id="sysmenu_pacing"
                                        value={activePacing}
                                        onChange={(e) => setSettings({ ...settings, video_frame_pacing: normalizeFramePacingMode(e.target.value) })}
                                    >
                                        <option value="off">{t('settings.videoAudio.framePacingOff', 'Off (Low Latency)')}</option>
                                        <option value="auto">{t('settings.videoAudio.framePacingAuto', 'Auto (90% / <=40 ms)')}</option>
                                        <option value="smooth">{t('settings.videoAudio.framePacingSmooth', 'Smooth (99% / <=100 ms)')}</option>
                                    </select>
                                </div>
                            </div>
                        </div>

                        <div className="xs-sysmenu-section">
                            <h3>{t('systemMenu.quickGyroTitle', 'Gyroscope Aiming')}</h3>
                            <div className="xs-sysmenu-controls">
                                <div className="xs-sysmenu-row">
                                    <label htmlFor="sysmenu_gyro_mode">{t('settings.input.gyroModeLabel', 'Gyro Mode')}</label>
                                    <select
                                        id="sysmenu_gyro_mode"
                                        value={activeGyroMode}
                                        onChange={(e) => setSettings({ ...settings, input_gyro_mode: normalizeGyroMode(e.target.value) })}
                                    >
                                        <option value="off">{t('settings.input.gyroModeOff', 'Off')}</option>
                                        <option value="right_stick">{t('settings.input.gyroModeRightStick', 'Right Stick (Controller)')}</option>
                                        <option value="mouse">{t('settings.input.gyroModeMouse', 'Mouse (FPS / Pointer)')}</option>
                                    </select>
                                </div>
                                <div className="xs-sysmenu-row">
                                    <label htmlFor="sysmenu_gyro_activation">{t('settings.input.gyroActivationLabel', 'Gyro Activation')}</label>
                                    <select
                                        id="sysmenu_gyro_activation"
                                        value={activeGyroActivation}
                                        onChange={(e) => setSettings({ ...settings, input_gyro_activation: normalizeGyroActivation(e.target.value) })}
                                    >
                                        <option value="left_trigger">{t('settings.input.gyroActivationLeftTrigger', 'Hold Left Trigger (LT)')}</option>
                                        <option value="right_trigger">{t('settings.input.gyroActivationRightTrigger', 'Hold Right Trigger (RT)')}</option>
                                        <option value="left_or_right_trigger">{t('settings.input.gyroActivationEitherTrigger', 'Hold LT or RT')}</option>
                                        <option value="left_bumper">{t('settings.input.gyroActivationLeftBumper', 'Hold Left Bumper (LB)')}</option>
                                        <option value="always">{t('settings.input.gyroActivationAlways', 'Always On')}</option>
                                    </select>
                                </div>
                                <div className="xs-sysmenu-row">
                                    <label htmlFor="sysmenu_gyro_yaw_axis">{t('settings.input.gyroYawAxisLabel', 'Horizontal Turn Axis')}</label>
                                    <select
                                        id="sysmenu_gyro_yaw_axis"
                                        value={activeGyroYawAxis}
                                        onChange={(e) => setSettings({ ...settings, input_gyro_yaw_axis: normalizeGyroYawAxis(e.target.value) })}
                                    >
                                        <option value="auto">{t('settings.input.gyroYawAxisAuto', 'Auto (Smart Combined — Recommended)')}</option>
                                        <option value="player_space">{t('settings.input.gyroYawAxisPlayerSpace', 'Player Space (Gravity)')}</option>
                                        <option value="yaw">{t('settings.input.gyroYawAxisYaw', 'Yaw (Rotate flat)')}</option>
                                        <option value="roll">{t('settings.input.gyroYawAxisRoll', 'Roll (Tilt like steering wheel)')}</option>
                                        <option value="combined">{t('settings.input.gyroYawAxisCombined', 'Combined (Yaw + Roll)')}</option>
                                    </select>
                                </div>
                                <div className="xs-sysmenu-row">
                                    <label htmlFor="sysmenu_gyro_swap_axes">{t('settings.input.gyroSwapAxesLabel', 'Swap X / Y Axes')}</label>
                                    <input
                                        id="sysmenu_gyro_swap_axes"
                                        type="checkbox"
                                        checked={activeGyroSwapAxes}
                                        onChange={(e) => setSettings({ ...settings, input_gyro_swap_axes: e.target.checked })}
                                    />
                                </div>
                                <div className="xs-sysmenu-row">
                                    <label htmlFor="sysmenu_gyro_anti_deadzone">{t('settings.input.gyroAntiDeadzoneLabel', 'Right Stick Anti-Deadzone')} ({activeGyroAntiDeadzone}%)</label>
                                    <input
                                        id="sysmenu_gyro_anti_deadzone"
                                        type="range"
                                        min={0}
                                        max={35}
                                        step={1}
                                        value={activeGyroAntiDeadzone}
                                        onChange={(e) => setSettings({ ...settings, input_gyro_anti_deadzone: clampGyroAntiDeadzone(Number(e.target.value)) })}
                                    />
                                </div>
                                <div className="xs-sysmenu-row">
                                    <label htmlFor="sysmenu_gyro_sens">{t('settings.input.gyroSensitivityLabel', 'Gyro Sensitivity')} ({activeGyroSens}%)</label>
                                    <input
                                        id="sysmenu_gyro_sens"
                                        type="range"
                                        min={10}
                                        max={300}
                                        step={5}
                                        value={activeGyroSens}
                                        onChange={(e) => setSettings({ ...settings, input_gyro_sensitivity: clampGyroSensitivity(Number(e.target.value)) })}
                                    />
                                </div>
                            </div>
                        </div>

                        <div className="xs-sysmenu-footer">
                            <Button
                                label={t('streamWindow.disconnectBtn')}
                                className="btn"
                                onClick={() => {
                                    onClose()
                                    props.onDisconnect?.()
                                }}
                            />
                            <Button
                                id="xenonstream_system_menu_end_stream"
                                label={confirmEndStream ? t('systemMenu.confirmEndStreamBtn', 'Confirm End Stream') : t('streamWindow.endStreamBtn')}
                                className="btn-cancel"
                                onClick={() => {
                                    if (!confirmEndStream) {
                                        setConfirmEndStream(true)
                                    } else {
                                        onClose()
                                        props.onEndStreamDirect?.()
                                    }
                                }}
                            />
                        </div>
                    </React.Fragment>
                )}
            </div>
        </div>
    )
}
