import GamepadDriver from 'xbox-xcloud-player/dist/Driver/Gamepad'
import { applyButtonRemap, GamepadButtonMap, sanitizeButtonRemap } from '../../shared/gamepadRemap'
import { DEFAULT_MENU_SHORTCUT_PRESET, GamepadMenuShortcutPreset, normalizeMenuShortcutPreset } from '../../shared/gamepadShortcut'
import { DEFAULT_GYRO_CONFIG, GyroConfig, GyroProcessor, isGyroActiveForState, sanitizeGyroConfig } from '../../shared/gyroProcessor'
import { GyroInputService } from './gyroService'

// Report type of vibration messages on the input channel (see Channel/Input in the library)
const VIBRATION_REPORT = 128

function actuatorEffectType(actuator: any): string {
    if (typeof actuator?.type === 'string' && actuator.type !== '') {
        return actuator.type
    }
    if (Array.isArray(actuator?.effects)) {
        const first = actuator.effects.find((entry: unknown) => typeof entry === 'string' && entry !== '')
        if (first) {
            return first
        }
    }
    return 'dual-rumble'
}

export function clampVibrationStrength(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return 100
    }
    return Math.max(0, Math.min(100, Math.round(value)))
}

export async function testGamepadVibration(strength: number): Promise<boolean> {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
        return false
    }
    const scale = clampVibrationStrength(strength) / 100
    if (scale <= 0) {
        return false
    }

    const gamepads = navigator.getGamepads().filter((gamepad) => gamepad?.connected && gamepad.buttons.length >= 4)
    let triggered = false
    for (const gamepad of gamepads) {
        const actuator = gamepad?.vibrationActuator as any
        if (!actuator || typeof actuator.playEffect !== 'function') {
            continue
        }
        try {
            await actuator.playEffect(actuatorEffectType(actuator), {
                startDelay: 0,
                duration: 220,
                strongMagnitude: Math.min(1, 0.7 * scale),
                weakMagnitude: Math.min(1, 0.7 * scale),
            })
            triggered = true
        } catch {
            // Ignore unsupported or disconnected actuators
        }
    }
    return triggered
}

// The console only knows controller 0 until more are announced, but navigator.getGamepads() can
// leave slot 0 empty (macOS with Electron 42 puts the first controller in slot 1 or 2).
// Renumber the connected controllers 0, 1, 2... instead of sending the browser slot index.
export default class CompactGamepadDriver extends GamepadDriver {

    _vibrationIntervals = {}
    _stopped = false
    localCoopEnabled = false
    _buttonRemap: GamepadButtonMap = {}
    _vibrationStrength = 100
    _menuComboPreset: GamepadMenuShortcutPreset = DEFAULT_MENU_SHORTCUT_PRESET
    _gyroConfig: GyroConfig = { ...DEFAULT_GYRO_CONFIG }
    _gyroService: GyroInputService | null = null
    _gyroProcessor = new GyroProcessor()
    _lastGyroStickX = 0
    _lastGyroStickY = 0
    _lastGyroOutputMs = 0
    _paused = false
    _sentNeutralWhilePaused = false
    _unpauseGuardUntil = 0
    _running = false

    constructor(options?: {
        localCoopEnabled?: boolean
        buttonRemap?: GamepadButtonMap
        vibrationStrength?: number
        menuComboPreset?: GamepadMenuShortcutPreset
        gyroConfig?: Partial<GyroConfig>
    }){
        super()
        this.localCoopEnabled = Boolean(options?.localCoopEnabled)
        this._buttonRemap = sanitizeButtonRemap(options?.buttonRemap)
        this._vibrationStrength = clampVibrationStrength(options?.vibrationStrength)
        this._menuComboPreset = normalizeMenuShortcutPreset(options?.menuComboPreset)
        this._gyroConfig = sanitizeGyroConfig(options?.gyroConfig as any)
    }

    setVibrationStrength(strength: number){
        this._vibrationStrength = clampVibrationStrength(strength)
    }

    setMenuComboPreset(preset: GamepadMenuShortcutPreset){
        this._menuComboPreset = normalizeMenuShortcutPreset(preset)
    }

    setGyroConfig(raw: Partial<Record<string, unknown>> | undefined){
        this._gyroConfig = sanitizeGyroConfig(raw)
        if (this._gyroConfig.mode === 'off') {
            this._gyroService?.stop()
            this._gyroService = null
            this._gyroProcessor.reset()
            this._lastGyroStickX = 0
            this._lastGyroStickY = 0
            this._lastGyroOutputMs = 0
        } else if (this._running) {
            if (!this._gyroService) {
                this._gyroService = new GyroInputService()
            }
            this._gyroService.start()
        }
    }

    setPaused(paused: boolean){
        if (paused === this._paused) {
            return
        }
        this._paused = paused
        if (paused) {
            this._sentNeutralWhilePaused = false
            this._gyroProcessor.reset()
            this._lastGyroStickX = 0
            this._lastGyroStickY = 0
            this._lastGyroOutputMs = 0
        } else {
            this._unpauseGuardUntil = performance.now() + 180
        }
    }

    mapStateLabels(buttons, axes){
        const state = super.mapStateLabels(buttons, axes)
        // Upstream Gamepad.ts maps (buttons[8] && buttons[9]) to Nexus; suppress that when View+Menu is the XenonStream menu combo
        if (this._menuComboPreset === 'view_menu' && !(buttons[16]?.value) && !this._shadowGamepad[0]?.Nexus) {
            state.Nexus = 0
        }
        return applyButtonRemap(state, this._buttonRemap)
    }

    start(){
        this._running = true
        this._stopped = false
        this.handleVibration()
        if (this._gyroConfig.mode !== 'off') {
            if (!this._gyroService) {
                this._gyroService = new GyroInputService()
            }
            this._gyroService.start()
        }
        this._activeGamepads = { 0: false, 1: false, 2: false, 3: false }
        this._activeGamepadsInterval = setInterval(() => {
            const control = this._application?.getChannelProcessor('control')
            if(control === undefined){
                return
            }
            this.handleVibration()

            if(!this.localCoopEnabled){
                return
            }

            const connected = this.connectedGamepads().length
            // Controller 0 is always connected on the console side
            for(let index = 1; index < 4; index++){
                if(index < connected && this._activeGamepads[index] === false){
                    control.sendGamepadAdded(index)
                    this._activeGamepads[index] = true

                } else if(index >= connected && this._activeGamepads[index] === true){
                    control.sendGamepadRemoved(index)
                    this._activeGamepads[index] = false
                }
            }
        }, 500)

        window.addEventListener('keydown', this._downFunc)
        window.addEventListener('keyup', this._upFunc)
    }

    // The library reads the controller on a timer of its own (about 60 Hz) and the input channel sends what was
    // read on another (16 ms). They are never in step, so a button waited twice: 17 ms on average, up to 34.
    // Read when the channel is about to send instead: 8 ms on average, with the same number of packets.
    run(){
        this._stopped = false
        this.handleVibration()
        const input = this._application?.getChannelProcessor('input')
        if(input === undefined || input._readsOnSend === true){
            return
        }
        input._readsOnSend = true

        const takeQueue = input.getGamepadQueue.bind(input)
        input.getGamepadQueue = (size?: number) => {
            if(this._stopped === false){
                const states = this.requestStates()
                if(states[0] !== undefined && this._nexusOverrideN === true){
                    states[0].Nexus = 1
                }
                input._inputFps.count()
                input.queueGamepadStates(states)
            }
            return takeQueue(size)
        }
    }

    stop(){
        this._running = false
        this._stopped = true
        this._gyroService?.stop()
        this._gyroService = null
        this._gyroProcessor.reset()
        this._lastGyroStickX = 0
        this._lastGyroStickY = 0
        this._lastGyroOutputMs = 0
        super.stop()
        for(const index in this._vibrationIntervals){
            clearInterval(this._vibrationIntervals[index])
        }
    }

    private neutralState(){
        return {
            GamepadIndex: 0,
            Nexus: 0,
            Menu: 0,
            View: 0,
            A: 0,
            B: 0,
            X: 0,
            Y: 0,
            DPadUp: 0,
            DPadDown: 0,
            DPadLeft: 0,
            DPadRight: 0,
            LeftShoulder: 0,
            RightShoulder: 0,
            LeftThumb: 0,
            RightThumb: 0,
            LeftTrigger: 0,
            RightTrigger: 0,
            LeftThumbXAxis: 0,
            LeftThumbYAxis: 0,
            RightThumbXAxis: 0,
            RightThumbYAxis: 0,
        }
    }

    requestStates(){
        this.handleVibration()
        if (this._paused) {
            this._sentNeutralWhilePaused = true
            return [this.neutralState()]
        }

        const gamepads = this.connectedGamepads()
        const active = this.localCoopEnabled ? gamepads.slice(0, 4) : gamepads.slice(0, 1)
        const now = performance.now()
        const inUnpauseGuard = now < this._unpauseGuardUntil

        const states = active.map((gamepad, index) => {
            const state = this.mapStateLabels(gamepad.buttons, gamepad.axes)
            state.GamepadIndex = index
            if (index === 0 && inUnpauseGuard) {
                state.A = 0
                state.B = 0
                state.View = 0
                state.Menu = 0
                state.LeftShoulder = 0
                state.RightShoulder = 0
            }
            return state
        })

        if (this._gyroConfig.mode !== 'off' && states[0] !== undefined) {
            if (!this._gyroService) {
                this._gyroService = new GyroInputService()
                if (this._running) {
                    this._gyroService.start()
                }
            }
            const consumed = this._gyroService.consumeSample(active, now)
            const gyroActive = isGyroActiveForState(states[0], this._gyroConfig.activation)
            if (consumed) {
                const out = this._gyroProcessor.process(consumed.sample, consumed.dtSec, this._gyroConfig, gyroActive)
                if (this._gyroConfig.mode === 'right_stick') {
                    this._lastGyroStickX = out.stickX
                    this._lastGyroStickY = out.stickY
                    this._lastGyroOutputMs = gyroActive ? now : 0
                    states[0].RightThumbXAxis = Math.max(-1, Math.min(1, (states[0].RightThumbXAxis || 0) + out.stickX))
                    states[0].RightThumbYAxis = Math.max(-1, Math.min(1, (states[0].RightThumbYAxis || 0) + out.stickY))
                } else if (this._gyroConfig.mode === 'mouse' && (out.mouseX !== 0 || out.mouseY !== 0)) {
                    const inputChannel = this._application?.getChannelProcessor('input')
                    if (inputChannel && Array.isArray(inputChannel._mouseFrames)) {
                        inputChannel._mouseFrames.push({
                            X: out.mouseX,
                            Y: out.mouseY,
                            WheelX: 0,
                            WheelY: 0,
                            Buttons: 0,
                            Relative: 0,
                        })
                    }
                }
            } else if (
                this._gyroConfig.mode === 'right_stick'
                && gyroActive
                && this._lastGyroOutputMs > 0
                && (now - this._lastGyroOutputMs) <= 120
            ) {
                // Hold the last processed stick vector briefly across single-tick polling gaps
                // so 60 Hz xCloud packets never snap to 0 between lower-rate sensor samples.
                states[0].RightThumbXAxis = Math.max(-1, Math.min(1, (states[0].RightThumbXAxis || 0) + this._lastGyroStickX))
                states[0].RightThumbYAxis = Math.max(-1, Math.min(1, (states[0].RightThumbYAxis || 0) + this._lastGyroStickY))
            } else if (!gyroActive || (now - this._lastGyroOutputMs) > 120) {
                this._lastGyroStickX = 0
                this._lastGyroStickY = 0
                this._lastGyroOutputMs = 0
            }
        }

        return states
    }

    // Vibration reports carry the console controller index, but the library looks it up in
    // navigator.getGamepads() and does not handle playEffect() failures (e.g. controller switched off).
    // Play them on the matching connected controller instead.
    handleVibration(){
        const input = this._application?.getChannelProcessor('input')
        if(input === undefined || input._compactVibration === true){
            return
        }
        input._compactVibration = true

        const onMessage = input.onMessage.bind(input)
        input.onMessage = (event: MessageEvent) => {
            const data = new DataView(event.data)
            if(data.byteLength < 13 || data.getUint8(0) !== VIBRATION_REPORT){
                onMessage(event)
                return
            }
            if(input._rumbleEnabled === true){
                this.playVibration(data)
            }
        }
    }

    playVibration(data: DataView){
        const scale = this._vibrationStrength / 100
        if (scale <= 0) {
            return
        }

        const index = data.getUint8(3)
        const leftMotor = Math.min(1, (data.getUint8(4) / 100) * scale)
        const rightMotor = Math.min(1, (data.getUint8(5) / 100) * scale)
        const leftTrigger = Math.min(1, (data.getUint8(6) / 100) * scale)
        const rightTrigger = Math.min(1, (data.getUint8(7) / 100) * scale)
        const duration = data.getUint16(8, true)
        const delay = data.getUint16(10, true)
        let repeat = data.getUint8(12)

        const play = () => {
            const actuator = this.connectedGamepads()[index]?.vibrationActuator as any
            if(! actuator || typeof actuator.playEffect !== 'function'){
                return
            }

            const effectType = actuatorEffectType(actuator)
            const effect = { startDelay: 0, duration: duration, strongMagnitude: leftMotor, weakMagnitude: rightMotor, leftTrigger: leftTrigger, rightTrigger: rightTrigger }
            if(effectType === 'dual-rumble'){
                // No trigger motors: blend the trigger rumble into the weak motor (same as the library)
                const intensityRumble = rightMotor < .6 ? (.6 - rightMotor) / 2 : 0
                const intensityTriggers = (leftTrigger + rightTrigger) / 4
                effect.weakMagnitude = Math.min(1, rightMotor + Math.min(intensityRumble, intensityTriggers))
                effect.leftTrigger = 0
                effect.rightTrigger = 0
            }
            Promise.resolve(actuator.playEffect(effectType, effect)).catch(() => {
                // Defensive fallback for actuators that reject trigger-rumble fields
                if (effect.leftTrigger > 0 || effect.rightTrigger > 0) {
                    Promise.resolve(actuator.playEffect(effectType, {
                        startDelay: 0,
                        duration,
                        strongMagnitude: leftMotor,
                        weakMagnitude: rightMotor,
                    })).catch(() => {})
                }
            })
        }

        clearInterval(this._vibrationIntervals[index])
        play()
        if(repeat > 0){
            this._vibrationIntervals[index] = setInterval(() => {
                if(repeat <= 0){
                    clearInterval(this._vibrationIntervals[index])
                    return
                }
                repeat--
                play()
            }, delay + duration)
        }
    }

    // Controllers with the standard mapping come first, then the other devices in browser order, so that
    // headsets, UPS units or keyboards exposed as gamepads do not take the controller 0 slot.
    // Devices with fewer than 4 buttons cannot be used as a controller.
    connectedGamepads(){
        const gamepads = navigator.getGamepads().filter((gamepad) => gamepad?.connected && gamepad.buttons.length >= 4)
        return [
            ...gamepads.filter((gamepad) => gamepad.mapping === 'standard'),
            ...gamepads.filter((gamepad) => gamepad.mapping !== 'standard'),
        ]
    }
}
