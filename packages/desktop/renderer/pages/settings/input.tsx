import React from 'react'
import Head from 'next/head'

import SettingsSidebar from '../../components/settings/sidebar'
import Card from '../../components/ui/card'
import Button from '../../components/ui/button'

import { useSettings } from '../../context/userContext'
import { STICK_KEYS } from '../../lib/stickkeys'
import { MOUSE_SENSITIVITY_MAX, MOUSE_SENSITIVITY_MIN, normalizeMouseSensitivity } from '../../lib/mousesensitivity'
import { defaultSettings } from '../../context/userContext.defaults'
import { REMAPPABLE_BUTTONS, RemappableButton, sanitizeButtonRemap } from '../../../shared/gamepadRemap'
import { clampMenuShortcutHoldMs, MENU_SHORTCUT_HOLD_MAX_MS, MENU_SHORTCUT_HOLD_MIN_MS, normalizeMenuShortcutPreset } from '../../../shared/gamepadShortcut'
import { normalizeOskMode } from '../../../shared/oskLayout'
import { clampGyroDeadzone, clampGyroSensitivity, clampGyroSmoothing, normalizeGyroActivation, normalizeGyroMode } from '../../../shared/gyroProcessor'
import { clampVibrationStrength, testGamepadVibration } from '../../lib/gamepaddriver'
import { GyroDeviceStatus, requestGyroHidController } from '../../lib/gyroService'

import { useTranslation } from 'react-i18next'

function invert(obj) {
    const new_obj = {}
    for (const prop in obj) {
        new_obj[obj[prop]] = prop
    }
    return new_obj
}

function KeySettings({keyConfigs, setKeyConfig}) {
    const { t } = useTranslation()
    const mappableButtons = ['DPadUp', 'DPadDown', 'DPadLeft', 'DPadRight', 'A', 'B', 'X', 'Y', 'View', 'Menu', 'Nexus', 'LeftShoulder', 'RightShoulder', 'LeftTrigger', 'RightTrigger', 'LeftThumb', 'RightThumb', ...STICK_KEYS]
    // console.log('KEYS:', keyConfigs, mappableButtons)
    keyConfigs = invert(keyConfigs)
    return <div>
        {
            mappableButtons.map(
                (btn:string) => {
                    let fullBtnText = ''

                    switch(btn){
                        case 'DPadUp':
                            fullBtnText = t('settings.input.dPadUp')
                            break
                        case 'DPadDown':
                            fullBtnText = t('settings.input.dPadDown')
                            break
                        case 'DPadLeft':
                            fullBtnText = t('settings.input.dPadLeft')
                            break
                        case 'DPadRight':
                            fullBtnText = t('settings.input.dPadRight')
                            break
                        case 'LeftShoulder':
                            fullBtnText = t('settings.input.leftShoulder')
                            break
                        case 'RightShoulder':
                            fullBtnText = t('settings.input.rightShoulder')
                            break
                        case 'LeftTrigger':
                            fullBtnText = t('settings.input.leftTrigger')
                            break
                        case 'RightTrigger':
                            fullBtnText = t('settings.input.rightTrigger')
                            break
                        case 'LeftThumb':
                            fullBtnText = t('settings.input.leftThumb')
                            break
                        case 'RightThumb':
                            fullBtnText = t('settings.input.rightThumb')
                            break
                        case 'View':
                            fullBtnText = t('settings.input.view')
                            break
                        case 'Menu':
                            fullBtnText = t('settings.input.menu')
                            break
                        case 'Nexus':
                            fullBtnText = t('settings.input.nexus')
                            break
                        default:
                            // The directions of the sticks have one string each: leftStickUp, rightStickLeft, ...
                            fullBtnText = STICK_KEYS.includes(btn) ? t(`settings.input.${btn.charAt(0).toLowerCase()}${btn.slice(1)}`) : btn
                            break
                    }

                    return <p key={btn}>
                        <label>{fullBtnText}</label>
                        <label style={{minWidth: 0, display: 'flex', alignItems: 'center', gap: '8px'}}>
                            <input type='text' className='text' onKeyUp={(e) => setKeyConfig(btn, e)} readOnly value={keyConfigs[btn] ?? t('settings.input.none')}/>
                            { keyConfigs[btn] !== undefined ? <Button label={<i className="fa-solid fa-xmark"></i>} title={t('settings.input.none')} className='btn-small' onClick={() => setKeyConfig(btn, { key: 'Escape', target: { blur: () => undefined } })}></Button> : '' }
                        </label>
                    </p>
                }
            )
        }
    </div>
}

// Chromium may expose no actuator (undefined, not null) and newer versions list `effects` instead of `type`.
function rumbleLabel(actuator: unknown, notSupported: string): string {
    if (!actuator || typeof actuator !== 'object') return notSupported
    const { type, effects } = actuator as { type?: unknown, effects?: unknown }
    if (typeof type === 'string' && type !== '') return type
    if (Array.isArray(effects) && effects.length > 0) return effects.filter((e) => typeof e === 'string').join(', ')
    return notSupported
}

function SettingsInput() {
    const { settings, setSettings} = useSettings()
    const [ controllerPing, setControllerPing] = React.useState(0)
    const [ gyroStatus, setGyroStatus ] = React.useState<GyroDeviceStatus | null>(null)

    const [controllerKeys, setControllerKeys] = React.useState(settings.input_mousekeyboard_config)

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

    function setKeyConfig(button:string, event) {
        let ckeys = controllerKeys
        if(ckeys === undefined) {
            ckeys = {} as any
        }


        for (const ckeysKey of Object.keys(ckeys)) {
            if(ckeys[ckeysKey] === button) delete ckeys[ckeysKey]
        }

        if (event.key !== 'Escape')
            ckeys[event.key] = button

        setControllerKeys(ckeys)

        event.target.blur()

        setSettings({
            ...settings,
            input_mousekeyboard_config: ckeys,
        })
    }

    function resetDefaults(){
        if(!confirm(t('settings.common.resetDefaultsConfirm'))) return

        const cfg = { ...defaultSettings.input_mousekeyboard_config }
        setControllerKeys(cfg)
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
            input_gyro_sensitivity: defaultSettings.input_gyro_sensitivity,
            input_gyro_deadzone: defaultSettings.input_gyro_deadzone,
            input_gyro_smoothing: defaultSettings.input_gyro_smoothing,
            input_gyro_invert_x: defaultSettings.input_gyro_invert_x,
            input_gyro_invert_y: defaultSettings.input_gyro_invert_y,
            input_mousekeyboard_config: cfg,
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
                            <span style={{ marginLeft: '12px', fontSize: '13px', color: gyroStatus.connected ? '#4ade80' : '#94a3b8' }}>
                                {gyroStatus.connected
                                    ? `${t('settings.input.gyroStatusConnected', 'Connected')}: ${gyroStatus.deviceName}`
                                    : (gyroStatus.supported
                                        ? t('settings.input.gyroStatusDisconnected', 'No WebHID gyro controller paired yet')
                                        : t('settings.input.gyroStatusUnsupported', 'WebHID unavailable on this platform'))}
                            </span>
                        ) : null}
                    </p>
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
                    <h1>{t('settings.input.keyboardMappingsTitle')}</h1>
                    <KeySettings keyConfigs={controllerKeys} setKeyConfig={setKeyConfig} />
                </Card>

                <p style={{ textAlign: 'right' }}>
                    <Button onClick={ resetDefaults } className='btn-small' label={ t('settings.common.resetDefaultsBtn') }></Button>
                </p>
            </SettingsSidebar>


        </React.Fragment>
    )
}

export default SettingsInput
