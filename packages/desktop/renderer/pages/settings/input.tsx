import React from 'react'
import Head from 'next/head'

import SettingsSidebar from '../../components/settings/sidebar'
import Card from '../../components/ui/card'
import Button from '../../components/ui/button'
import KbmSettings from '../../components/settings/kbm-settings'

import { useSettings } from '../../context/userContext'
import { MOUSE_SENSITIVITY_MAX, MOUSE_SENSITIVITY_MIN, normalizeMouseSensitivity } from '../../lib/mousesensitivity'
import { defaultSettings } from '../../context/userContext.defaults'
import { REMAPPABLE_BUTTONS, RemappableButton, sanitizeButtonRemap } from '../../../shared/gamepadRemap'
import { clampMenuShortcutHoldMs, MENU_SHORTCUT_HOLD_MAX_MS, MENU_SHORTCUT_HOLD_MIN_MS, normalizeMenuShortcutPreset } from '../../../shared/gamepadShortcut'
import { normalizeOskMode } from '../../../shared/oskLayout'
import {
    clampGyroDeadzone,
    clampGyroSensitivity,
    clampGyroSmoothing,
    GyroConfig,
    GyroProcessor,
    GyroYawAxis,
    normalizeGyroActivation,
    normalizeGyroMode,
    normalizeGyroYawAxis,
    resolveGyroAxes,
    sanitizeGyroConfig,
} from '../../../shared/gyroProcessor'
import { GyroAngularVelocity } from '../../../shared/gyroProtocol'
import { clampVibrationStrength, testGamepadVibration } from '../../lib/gamepaddriver'
import { GyroDeviceStatus, GyroInputService, GyroSource, requestGyroHidController } from '../../lib/gyroService'

import { useTranslation } from 'react-i18next'
import { askConfirm } from '../../lib/confirm'

// Chromium may expose no actuator (undefined, not null) and newer versions list `effects` instead of `type`.
function rumbleLabel(actuator: unknown, notSupported: string): string {
    if (!actuator || typeof actuator !== 'object') return notSupported
    const { type, effects } = actuator as { type?: unknown, effects?: unknown }
    if (typeof type === 'string' && type !== '') return type
    if (Array.isArray(effects) && effects.length > 0) return effects.filter((e) => typeof e === 'string').join(', ')
    return notSupported
}

interface GyroLiveTesterProps {
    config: GyroConfig
}

function GyroLiveTester({ config }: GyroLiveTesterProps) {
    const { t } = useTranslation()
    const processorRef = React.useRef<GyroProcessor | null>(null)
    const configRef = React.useRef(config)
    configRef.current = config
    const lastSampleRef = React.useRef<GyroAngularVelocity | null>(null)
    const [readout, setReadout] = React.useState<{
        source: GyroSource
        yaw: number
        pitch: number
        roll: number
        dotX: number
        dotY: number
        active: boolean
    }>({ source: 'none', yaw: 0, pitch: 0, roll: 0, dotX: 0, dotY: 0, active: false })

    React.useEffect(() => {
        const service = new GyroInputService()
        const processor = new GyroProcessor()
        processorRef.current = processor
        service.start()

        const timer = window.setInterval(() => {
            const pads = typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function'
                ? navigator.getGamepads()
                : []
            const consumed = service.consumeSample(pads, performance.now())
            const cfg = configRef.current
            if (consumed) {
                lastSampleRef.current = consumed.sample
                const testCfg: GyroConfig = { ...cfg, mode: 'right_stick' }
                const mapped = resolveGyroAxes(consumed.sample, cfg.yawAxis, cfg.swapAxes)
                const out = processor.process(consumed.sample, consumed.dtSec, testCfg, true)
                setReadout({
                    source: consumed.source,
                    yaw: Math.round(mapped.yaw * 10) / 10,
                    pitch: Math.round(mapped.pitch * 10) / 10,
                    roll: Math.round(consumed.sample.rollDegPerSec * 10) / 10,
                    dotX: Math.max(-1, Math.min(1, out.stickX)),
                    dotY: Math.max(-1, Math.min(1, out.stickY)),
                    active: true,
                })
            } else {
                const status = service.getStatus()
                setReadout((prev) => (prev.active || prev.source !== status.source
                    ? { ...prev, source: status.source, active: false }
                    : prev))
            }
        }, 50)

        return () => {
            window.clearInterval(timer)
            service.stop()
            processor.reset()
            processorRef.current = null
            lastSampleRef.current = null
        }
    }, [])

    const sourceLabels: Record<GyroSource, string> = {
        webhid: t('settings.input.gyroSourceWebhid', 'WebHID'),
        generic_sensor: t('settings.input.gyroSourceGenericSensor', 'Generic Sensor'),
        gamepad_pose: t('settings.input.gyroSourceGamepadPose', 'Gamepad Pose'),
        devicemotion: t('settings.input.gyroSourceDeviceMotion', 'DeviceMotion'),
        none: t('settings.input.gyroSourceNone', 'No signal'),
    }

    const handleCalibrate = () => {
        if (lastSampleRef.current && processorRef.current) {
            processorRef.current.calibrate(lastSampleRef.current, configRef.current)
            processorRef.current.reset()
            setReadout((prev) => ({ ...prev, dotX: 0, dotY: 0 }))
        }
    }

    const dotLeft = 48 + readout.dotX * 38
    const dotTop = 48 + readout.dotY * 38

    return (
        <div
            id="setting-gyro-tester"
            style={{
                display: 'flex',
                alignItems: 'center',
                gap: '16px',
                flexWrap: 'wrap',
                marginTop: '10px',
                padding: '12px',
                borderRadius: '10px',
                background: 'rgba(15, 23, 32, 0.72)',
                border: '1px solid rgba(74, 222, 128, 0.2)',
            }}
        >
            <div
                aria-hidden="true"
                style={{
                    position: 'relative',
                    width: '96px',
                    height: '96px',
                    flex: '0 0 96px',
                    borderRadius: '50%',
                    background: 'rgba(6, 10, 13, 0.9)',
                    border: '1px solid rgba(148, 163, 184, 0.35)',
                }}
            >
                <span style={{ position: 'absolute', left: '50%', top: '8px', bottom: '8px', width: '1px', background: 'rgba(148, 163, 184, 0.22)' }} />
                <span style={{ position: 'absolute', top: '50%', left: '8px', right: '8px', height: '1px', background: 'rgba(148, 163, 184, 0.22)' }} />
                <span
                    data-gyro-test-dot=""
                    data-dot-x={readout.dotX.toFixed(3)}
                    data-dot-y={readout.dotY.toFixed(3)}
                    style={{
                        position: 'absolute',
                        left: `${dotLeft.toFixed(1)}px`,
                        top: `${dotTop.toFixed(1)}px`,
                        width: '12px',
                        height: '12px',
                        borderRadius: '50%',
                        transform: 'translate(-50%, -50%)',
                        background: readout.active ? '#4ade80' : '#64748b',
                        boxShadow: readout.active ? '0 0 10px rgba(74, 222, 128, 0.8)' : 'none',
                    }}
                />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: '180px' }}>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#e2e8f0' }}>
                    {t('settings.input.gyroTestTitle', 'Live Gyroscope Test')}
                    <span
                        data-gyro-test-source={readout.source}
                        style={{
                            marginInlineStart: '8px',
                            fontSize: '11px',
                            fontWeight: 600,
                            padding: '2px 7px',
                            borderRadius: '999px',
                            background: readout.source === 'none' ? 'rgba(100, 116, 139, 0.25)' : 'rgba(16, 185, 129, 0.2)',
                            color: readout.source === 'none' ? '#94a3b8' : '#4ade80',
                        }}
                    >
                        {sourceLabels[readout.source]}
                    </span>
                </div>
                <div
                    data-gyro-test-readout=""
                    style={{ fontFamily: 'monospace', fontSize: '12px', color: '#cbd5e1' }}
                >
                    {`Yaw: ${readout.yaw.toFixed(1)} °/s · Pitch: ${readout.pitch.toFixed(1)} °/s · Roll: ${readout.roll.toFixed(1)} °/s`}
                </div>
                <div>
                    <Button
                        id="setting-gyro-calibrate"
                        label={t('settings.input.gyroCalibrateBtn', 'Calibrate / Zero')}
                        className="btn-small"
                        onClick={handleCalibrate}
                    />
                </div>
            </div>
        </div>
    )
}

function SettingsInput() {
    const { settings, setSettings} = useSettings()
    const [ controllerPing, setControllerPing] = React.useState(0)
    const [ gyroStatus, setGyroStatus ] = React.useState<GyroDeviceStatus | null>(null)

    const { t } = useTranslation()

    React.useEffect(() => {
        console.log('Last controller check:', controllerPing)
        const controllerInterval = setInterval(() => {
            setControllerPing(Date.now())
        }, 1000)

        return () => {
            clearInterval(controllerInterval)
        }
    }, [])

    function setControllerVibration(){
        setSettings({
            ...settings,
            controller_vibration: (! settings.controller_vibration),
        })
    }

    function setVibrationStrength(e: React.ChangeEvent<HTMLInputElement>){
        setSettings({
            ...settings,
            controller_vibration_strength: clampVibrationStrength(Number(e.target.value)),
        })
    }

    function setTouchInput(){
        setSettings({
            ...settings,
            input_touch: (! settings.input_touch),
        })
    }

    function setTouchLayoutPreset(preset: string){
        setSettings({
            ...settings,
            touch_layout_preset: preset,
        })
    }

    // "Keyboard to Gamepad" is the opposite of input_newgamepad. It conflicts with Mouse & Keyboard (every key would act twice),
    // so at most one of the two is on: turning one on turns the other off, turning one off leaves both off.
    const keyboardToGamepad = !settings.input_newgamepad && !settings.input_mousekeyboard

    function setMKBInput(){
        const enable = !settings.input_mousekeyboard

        setSettings({
            ...settings,
            input_mousekeyboard: enable,
            input_newgamepad: enable || !keyboardToGamepad,
        })
    }

    function setMouseSensitivityInput(e){
        setSettings({
            ...settings,
            input_mouse_sensitivity: normalizeMouseSensitivity(Number(e.target.value)),
        })
    }

    function setLegacyInput(){
        setSettings({
            ...settings,
            input_newgamepad: keyboardToGamepad,
            input_mousekeyboard: keyboardToGamepad ? settings.input_mousekeyboard : false,
        })
    }

    function setLocalCoop(){
        setSettings({
            ...settings,
            input_local_coop: (!settings.input_local_coop),
        })
    }

    function setGamepadButtonRemap(source: RemappableButton, target: string){
        const next = sanitizeButtonRemap({
            ...(settings.input_gamepad_remap || {}),
            [source]: target,
        })
        if (target === source) {
            delete next[source]
        }
        setSettings({
            ...settings,
            input_gamepad_remap: next,
        })
    }

    function resetGamepadButtonRemap(){
        setSettings({
            ...settings,
            input_gamepad_remap: {},
        })
    }

    async function resetDefaults(){
        if(!(await askConfirm(t('settings.common.resetDefaultsConfirm'), t('settings.common.resetDefaultsBtn')))) return

        setSettings({
            ...settings,
            controller_vibration: defaultSettings.controller_vibration,
            controller_vibration_strength: defaultSettings.controller_vibration_strength,
            input_touch: defaultSettings.input_touch,
            touch_layout_preset: defaultSettings.touch_layout_preset,
            input_mousekeyboard: defaultSettings.input_mousekeyboard,
            input_newgamepad: defaultSettings.input_newgamepad,
            input_local_coop: defaultSettings.input_local_coop,
            input_gamepad_remap: {},
            input_menu_shortcut: defaultSettings.input_menu_shortcut,
            input_menu_shortcut_hold_ms: defaultSettings.input_menu_shortcut_hold_ms,
            ui_onscreen_keyboard: defaultSettings.ui_onscreen_keyboard,
            input_gyro_mode: defaultSettings.input_gyro_mode,
            input_gyro_activation: defaultSettings.input_gyro_activation,
            input_gyro_yaw_axis: defaultSettings.input_gyro_yaw_axis,
            input_gyro_swap_axes: defaultSettings.input_gyro_swap_axes,
            input_gyro_sensitivity: defaultSettings.input_gyro_sensitivity,
            input_gyro_deadzone: defaultSettings.input_gyro_deadzone,
            input_gyro_smoothing: defaultSettings.input_gyro_smoothing,
            input_gyro_invert_x: defaultSettings.input_gyro_invert_x,
            input_gyro_invert_y: defaultSettings.input_gyro_invert_y,
            input_kbm_mouse: defaultSettings.input_kbm_mouse,
            input_kbm_mouse_sensitivity: defaultSettings.input_kbm_mouse_sensitivity,
            input_kbm_invert_y: defaultSettings.input_kbm_invert_y,
            input_kbm_default_preset: defaultSettings.input_kbm_default_preset,
            input_kbm_autoselect: defaultSettings.input_kbm_autoselect,
            input_kbm_native_hint: defaultSettings.input_kbm_native_hint,
        })
    }

    return (
        <React.Fragment>
            <Head>
                <title>XenonStream - {t('settings.input.pageTitle')}</title>
            </Head>

            <SettingsSidebar>
                <Card>
                    <h1>{t('settings.input.title')}</h1>

                    <p>
                        <label>{t('settings.input.enableVibration')}</label>
                        <span style={{ minWidth: 0 }}>
                            <input type='checkbox' aria-label={t('settings.input.enableVibration')} onChange={ setControllerVibration } checked={settings.controller_vibration} />
                        </span>
                    </p>

                    <p>
                        <label>{t('settings.input.vibrationStrength')}</label>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            <input
                                type='range'
                                min='0'
                                max='100'
                                step='5'
                                disabled={!settings.controller_vibration}
                                aria-label={t('settings.input.vibrationStrength')}
                                value={clampVibrationStrength(settings.controller_vibration_strength)}
                                onChange={setVibrationStrength}
                            />
                            <span>{clampVibrationStrength(settings.controller_vibration_strength)}%</span>
                            <Button
                                label={t('settings.input.testVibration')}
                                className='btn-small'
                                onClick={() => { void testGamepadVibration(settings.controller_vibration ? settings.controller_vibration_strength : 0) }}
                            />
                        </span><br />
                        <small>{t('settings.input.vibrationStrengthDescription')}</small>
                    </p>

                    <p>
                        <label>{t('settings.input.enableTouch')}</label>
                        <span style={{ minWidth: 0 }}>
                            <input type='checkbox' aria-label={t('settings.input.enableTouch')} onChange={ setTouchInput } checked={settings.input_touch} />
                        </span>
                    </p>

                    <p>
                        <label>{t('settings.input.touchLayoutPresetLabel')}</label>
                        <select value={ settings.touch_layout_preset || 'standard' } onChange={ (e) => setTouchLayoutPreset(e.target.value) }>
                            <option value='standard'>{t('settings.input.touchLayoutPresetValueStandard')}</option>
                            <option value='racing'>{t('settings.input.touchLayoutPresetValueRacing')}</option>
                            <option value='minimal'>{t('settings.input.touchLayoutPresetValueMinimal')}</option>
                        </select>
                    </p>

                    <p>
                        <label>{t('settings.input.enableMouseKeyboard')}</label>
                        <span style={{ minWidth: 0 }}>
                            <input type='checkbox' aria-label={t('settings.input.enableMouseKeyboard')} onChange={ setMKBInput } checked={settings.input_mousekeyboard} />
                        </span> <br />
                    </p>

                    <p>
                        <label>{t('settings.input.enableLegacy')}</label>
                        <span style={{ minWidth: 0 }}>
                            <input type='checkbox' aria-label={t('settings.input.enableLegacy')} onChange={ setLegacyInput } checked={keyboardToGamepad} />
                        </span><br />
                        <small>{t('settings.input.enableLegacyDescription')}</small>
                    </p>

                    <p>
                        <small>{t('settings.input.legacyWarning')}</small>
                    </p>

                    <p>
                        <label>{t('settings.input.enableLocalCoop')}</label>
                        <span style={{ minWidth: 0 }}>
                            <input type='checkbox' aria-label={t('settings.input.enableLocalCoop')} onChange={ setLocalCoop } checked={Boolean(settings.input_local_coop)} />
                        </span><br />
                        <small>{t('settings.input.enableLocalCoopDescription')}</small>
                    </p>
                </Card>

                <Card hidden={ !settings.input_mousekeyboard }>
                    <p>
                        <label>{t('settings.input.mouseSensitivity')}</label>
                        <input type='range' min={ MOUSE_SENSITIVITY_MIN } max={ MOUSE_SENSITIVITY_MAX } step='1' value={ normalizeMouseSensitivity(settings.input_mouse_sensitivity) } onChange={ setMouseSensitivityInput } />
                        ({ normalizeMouseSensitivity(settings.input_mouse_sensitivity) }%)<br />
                        <small>{t('settings.input.mouseSensitivityDescription')}</small>
                    </p>
                </Card>

                <Card>
                    <h1>{t('settings.input.controllerDetectedTitle')}</h1>

                    <p>{t('settings.input.controllerDetectedDescription')}</p>

                    <div>
                        {
                            (() => {
                                const connectedGamepads = Array.from(navigator.getGamepads()).filter((item) => item?.connected)

                                if (connectedGamepads.length === 0) {
                                    return <p>{t('settings.input.noControllerDetected')}</p>
                                }

                                return [0, 1, 2, 3].map((slot) => {
                                    const item = connectedGamepads[slot]
                                    return (
                                        <p key={ slot }>
                                            #{ slot + 1 } &nbsp;
                                            { (item) ?
                                                item.id + ' ' + t('settings.input.axesLabel') + ': ' + item.axes.length + ', ' + t('settings.input.buttonsLabel') + ': ' + item.buttons.length + ', ' + t('settings.input.rumbleLabel') + ': ' + rumbleLabel(item.vibrationActuator, t('settings.input.notSupportedLabel'))
                                                : t('settings.input.noControllerDetected')
                                            }
                                        </p>
                                    )
                                })
                            })()
                        }
                    </div>
                </Card>

                <Card>
                    <div id="settings_gamepad_shortcuts">
                    <h1>{t('settings.input.shortcutsTitle', 'Gamepad & System Shortcuts')}</h1>
                    <p><small>{t('settings.input.shortcutsDescription', 'Hold the selected controller combo in the main UI or during streaming to toggle the XenonStream System Menu without interfering with games.')}</small></p>

                    <p>
                        <label htmlFor="setting-menu-shortcut">{t('settings.input.menuShortcutLabel', 'System Menu Combo')}</label>
                        <select
                            id="setting-menu-shortcut"
                            value={normalizeMenuShortcutPreset(settings.input_menu_shortcut)}
                            onChange={(e) => setSettings({ ...settings, input_menu_shortcut: normalizeMenuShortcutPreset(e.target.value) })}
                        >
                            <option value="lb_rb_menu">{t('settings.input.menuShortcutPresetLbRbMenu', 'LB + RB + Menu')}</option>
                            <option value="view_menu">{t('settings.input.menuShortcutPresetViewMenu', 'View + Menu (Start + Select)')}</option>
                            <option value="lb_rb_view">{t('settings.input.menuShortcutPresetLbRbView', 'LB + RB + View')}</option>
                            <option value="ls_rs">{t('settings.input.menuShortcutPresetLsRs', 'LS + RS (L3 + R3)')}</option>
                            <option value="disabled">{t('settings.input.menuShortcutPresetDisabled', 'Disabled')}</option>
                        </select>
                    </p>

                    <p>
                        <label htmlFor="setting-menu-shortcut-hold">{t('settings.input.menuShortcutHoldLabel', 'Combo Hold Duration')}</label>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            <input
                                id="setting-menu-shortcut-hold"
                                type="range"
                                min={MENU_SHORTCUT_HOLD_MIN_MS}
                                max={MENU_SHORTCUT_HOLD_MAX_MS}
                                step="50"
                                disabled={normalizeMenuShortcutPreset(settings.input_menu_shortcut) === 'disabled'}
                                value={clampMenuShortcutHoldMs(settings.input_menu_shortcut_hold_ms)}
                                onChange={(e) => setSettings({ ...settings, input_menu_shortcut_hold_ms: clampMenuShortcutHoldMs(Number(e.target.value)) })}
                            />
                            <span>{clampMenuShortcutHoldMs(settings.input_menu_shortcut_hold_ms)} ms</span>
                        </span><br />
                        <small>{t('settings.input.menuShortcutHoldDescription', 'Hold duration required before opening the System Menu (200–1200 ms).')}</small>
                    </p>

                    <h2 style={{ fontSize: '15px', marginBottom: '8px' }}>{t('settings.input.shortcutsReferenceTitle', 'Active Shortcuts')}</h2>
                    <ul className="kv-list">
                        <li><label>{t('settings.input.menuShortcutLabel', 'System Menu Combo')}:</label> {normalizeMenuShortcutPreset(settings.input_menu_shortcut)} ({clampMenuShortcutHoldMs(settings.input_menu_shortcut_hold_ms)} ms)</li>
                        <li><label>B / Esc:</label> {t('settings.input.shortcutBackAction', 'Back / Close overlay')}</li>
                        <li><label>F9:</label> {t('streamWindow.fpsOverlayTitle')}</li>
                        <li><label>~ / P:</label> {t('streamWindow.debugTitle')} / {t('streamWindow.screenshotTitle')}</li>
                    </ul>
                    </div>
                </Card>

                <Card>
                    <div id="settings_onscreen_keyboard">
                    <h1>{t('settings.input.oskTitle')}</h1>
                    <p><small>{t('settings.input.oskDescription')}</small></p>

                    <p>
                        <label htmlFor="setting-onscreen-keyboard">{t('settings.input.oskModeLabel')}</label>
                        <select
                            id="setting-onscreen-keyboard"
                            value={normalizeOskMode(settings.ui_onscreen_keyboard)}
                            onChange={(e) => setSettings({ ...settings, ui_onscreen_keyboard: normalizeOskMode(e.target.value) })}
                        >
                            <option value="auto">{t('settings.input.oskModeAuto')}</option>
                            <option value="steam">{t('settings.input.oskModeSteam')}</option>
                            <option value="off">{t('settings.input.oskModeOff')}</option>
                        </select>
                    </p>
                    </div>
                </Card>

                <Card>
                    <div id="settings_gyro">
                    <h1>{t('settings.input.gyroTitle', 'Gyroscope Aiming (Steam Deck / DualSense / Switch Pro)')}</h1>
                    <p><small>{t('settings.input.gyroDescription', 'Map controller motion sensors (WebHID / Gamepad Pose / DeviceMotion) to Right Stick or Mouse aiming without native drivers.')}</small></p>

                    <p>
                        <label htmlFor="setting-gyro-mode">{t('settings.input.gyroModeLabel', 'Gyro Mode')}</label>
                        <select
                            id="setting-gyro-mode"
                            value={normalizeGyroMode(settings.input_gyro_mode)}
                            onChange={(e) => setSettings({ ...settings, input_gyro_mode: normalizeGyroMode(e.target.value) })}
                        >
                            <option value="off">{t('settings.input.gyroModeOff', 'Off')}</option>
                            <option value="right_stick">{t('settings.input.gyroModeRightStick', 'Right Stick (Controller)')}</option>
                            <option value="mouse">{t('settings.input.gyroModeMouse', 'Mouse (FPS / Pointer)')}</option>
                        </select>
                    </p>

                    <p>
                        <label htmlFor="setting-gyro-activation">{t('settings.input.gyroActivationLabel', 'Gyro Activation')}</label>
                        <select
                            id="setting-gyro-activation"
                            value={normalizeGyroActivation(settings.input_gyro_activation)}
                            onChange={(e) => setSettings({ ...settings, input_gyro_activation: normalizeGyroActivation(e.target.value) })}
                        >
                            <option value="left_trigger">{t('settings.input.gyroActivationLeftTrigger', 'Hold Left Trigger (LT)')}</option>
                            <option value="right_trigger">{t('settings.input.gyroActivationRightTrigger', 'Hold Right Trigger (RT)')}</option>
                            <option value="left_or_right_trigger">{t('settings.input.gyroActivationEitherTrigger', 'Hold LT or RT')}</option>
                            <option value="left_bumper">{t('settings.input.gyroActivationLeftBumper', 'Hold Left Bumper (LB)')}</option>
                            <option value="always">{t('settings.input.gyroActivationAlways', 'Always On')}</option>
                        </select>
                    </p>

                    <p>
                        <label htmlFor="setting-gyro-yaw-axis">{t('settings.input.gyroYawAxisLabel', 'Horizontal Turn Axis')}</label>
                        <select
                            id="setting-gyro-yaw-axis"
                            value={normalizeGyroYawAxis(settings.input_gyro_yaw_axis)}
                            onChange={(e) => setSettings({ ...settings, input_gyro_yaw_axis: normalizeGyroYawAxis(e.target.value) as GyroYawAxis })}
                        >
                            <option value="auto">{t('settings.input.gyroYawAxisAuto', 'Auto (Player Space — Recommended)')}</option>
                            <option value="yaw">{t('settings.input.gyroYawAxisYaw', 'Yaw (Rotate flat)')}</option>
                            <option value="roll">{t('settings.input.gyroYawAxisRoll', 'Roll (Tilt like steering wheel)')}</option>
                            <option value="combined">{t('settings.input.gyroYawAxisCombined', 'Combined (Yaw + Roll)')}</option>
                        </select>
                    </p>

                    <p>
                        <label htmlFor="setting-gyro-swap-axes">{t('settings.input.gyroSwapAxesLabel', 'Swap X / Y Axes')}</label>
                        <span style={{ minWidth: 0 }}>
                            <input
                                id="setting-gyro-swap-axes"
                                type="checkbox"
                                checked={Boolean(settings.input_gyro_swap_axes)}
                                onChange={(e) => setSettings({ ...settings, input_gyro_swap_axes: e.target.checked })}
                            />
                        </span>
                    </p>

                    <p>
                        <label htmlFor="setting-gyro-sensitivity">{t('settings.input.gyroSensitivityLabel', 'Gyro Sensitivity')}</label>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            <input
                                id="setting-gyro-sensitivity"
                                type="range"
                                min="10"
                                max="300"
                                step="5"
                                value={clampGyroSensitivity(settings.input_gyro_sensitivity)}
                                onChange={(e) => setSettings({ ...settings, input_gyro_sensitivity: clampGyroSensitivity(Number(e.target.value)) })}
                            />
                            <span>{clampGyroSensitivity(settings.input_gyro_sensitivity)}%</span>
                        </span>
                    </p>

                    <p>
                        <label htmlFor="setting-gyro-deadzone">{t('settings.input.gyroDeadzoneLabel', 'Gyro Deadzone')}</label>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            <input
                                id="setting-gyro-deadzone"
                                type="range"
                                min="0"
                                max="15"
                                step="0.5"
                                value={clampGyroDeadzone(settings.input_gyro_deadzone)}
                                onChange={(e) => setSettings({ ...settings, input_gyro_deadzone: clampGyroDeadzone(Number(e.target.value)) })}
                            />
                            <span>{clampGyroDeadzone(settings.input_gyro_deadzone)} °/s</span>
                        </span>
                    </p>

                    <p>
                        <label htmlFor="setting-gyro-smoothing">{t('settings.input.gyroSmoothingLabel', 'Gyro Smoothing')}</label>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            <input
                                id="setting-gyro-smoothing"
                                type="range"
                                min="0"
                                max="80"
                                step="5"
                                value={clampGyroSmoothing(settings.input_gyro_smoothing)}
                                onChange={(e) => setSettings({ ...settings, input_gyro_smoothing: clampGyroSmoothing(Number(e.target.value)) })}
                            />
                            <span>{clampGyroSmoothing(settings.input_gyro_smoothing)}%</span>
                        </span>
                    </p>

                    <p>
                        <label htmlFor="setting-gyro-invert-x">{t('settings.input.gyroInvertXLabel', 'Invert Gyro X')}</label>
                        <span style={{ minWidth: 0 }}>
                            <input
                                id="setting-gyro-invert-x"
                                type="checkbox"
                                checked={Boolean(settings.input_gyro_invert_x)}
                                onChange={(e) => setSettings({ ...settings, input_gyro_invert_x: e.target.checked })}
                            />
                        </span>
                    </p>

                    <p>
                        <label htmlFor="setting-gyro-invert-y">{t('settings.input.gyroInvertYLabel', 'Invert Gyro Y')}</label>
                        <span style={{ minWidth: 0 }}>
                            <input
                                id="setting-gyro-invert-y"
                                type="checkbox"
                                checked={Boolean(settings.input_gyro_invert_y)}
                                onChange={(e) => setSettings({ ...settings, input_gyro_invert_y: e.target.checked })}
                            />
                        </span>
                    </p>

                    <p>
                        <Button
                            id="setting-gyro-connect"
                            label={t('settings.input.gyroConnectBtn', 'Detect / Pair Gyro Controller')}
                            className="btn-small"
                            onClick={() => {
                                void requestGyroHidController().then((status) => setGyroStatus(status))
                            }}
                        />
                        {gyroStatus ? (
                            <span style={{ marginInlineStart: '12px', fontSize: '13px', color: gyroStatus.connected ? '#4ade80' : '#94a3b8' }}>
                                {gyroStatus.connected
                                    ? `${t('settings.input.gyroStatusConnected', 'Connected')}: ${gyroStatus.deviceName}`
                                    : (gyroStatus.supported
                                        ? t('settings.input.gyroStatusDisconnected', 'No WebHID gyro controller paired yet')
                                        : t('settings.input.gyroStatusUnsupported', 'WebHID unavailable on this platform'))}
                            </span>
                        ) : null}
                    </p>

                    <GyroLiveTester config={sanitizeGyroConfig(settings)} />
                    </div>
                </Card>

                <Card>
                    <h1>{t('settings.input.gamepadRemapTitle')}</h1>
                    <p><small>{t('settings.input.gamepadRemapDescription')}</small></p>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '8px 16px' }}>
                        {REMAPPABLE_BUTTONS.map((source) => {
                            const currentTarget = (settings.input_gamepad_remap && settings.input_gamepad_remap[source]) || source
                            return (
                                <p key={source} style={{ margin: '4px 0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                                    <label style={{ minWidth: 0 }}>{source}</label>
                                    <select
                                        aria-label={`${source} remap`}
                                        value={currentTarget}
                                        onChange={(e) => setGamepadButtonRemap(source, e.target.value)}
                                    >
                                        {REMAPPABLE_BUTTONS.map((target) => (
                                            <option key={target} value={target}>{target}</option>
                                        ))}
                                    </select>
                                </p>
                            )
                        })}
                    </div>
                    <p style={{ marginTop: '12px' }}>
                        <Button label={t('settings.input.gamepadRemapReset')} className='btn-small' onClick={resetGamepadButtonRemap}></Button>
                    </p>
                </Card>

                <Card hidden={ !keyboardToGamepad }>
                    <KbmSettings />
                </Card>

                <p style={{ textAlign: 'end' }}>
                    <Button onClick={ resetDefaults } className='btn-small' label={ t('settings.common.resetDefaultsBtn') }></Button>
                </p>
            </SettingsSidebar>


        </React.Fragment>
    )
}

export default SettingsInput
