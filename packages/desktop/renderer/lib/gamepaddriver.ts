import GamepadDriver from 'xbox-xcloud-player/dist/Driver/Gamepad'
import { applyButtonRemap, GamepadButtonMap, sanitizeButtonRemap } from '../../shared/gamepadRemap'

// Report type of vibration messages on the input channel (see Channel/Input in the library)
const VIBRATION_REPORT = 128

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
            await actuator.playEffect(actuator.type, {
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
    _runTimeout: ReturnType<typeof setTimeout>
    localCoopEnabled = false
    _buttonRemap: GamepadButtonMap = {}
    _vibrationStrength = 100

    constructor(options?: { localCoopEnabled?: boolean, buttonRemap?: GamepadButtonMap, vibrationStrength?: number }){
        super()
        this.localCoopEnabled = Boolean(options?.localCoopEnabled)
        this._buttonRemap = sanitizeButtonRemap(options?.buttonRemap)
        this._vibrationStrength = clampVibrationStrength(options?.vibrationStrength)
    }

    setVibrationStrength(strength: number){
        this._vibrationStrength = clampVibrationStrength(strength)
    }

    mapStateLabels(buttons, axes){
        const state = super.mapStateLabels(buttons, axes)
        return applyButtonRemap(state, this._buttonRemap)
    }

    start(){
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

    // Same as the library run(), but keeps the timer so that stop() can end the loop. The library
    // version reschedules itself forever, so every closed stream left a loop running.
    run(){
        const states = this.requestStates()
        if(states[0] !== undefined && this._nexusOverrideN === true){
            states[0].Nexus = 1
        }
        const input = this._application?.getChannelProcessor('input')
        input?._inputFps.count()
        input?.queueGamepadStates(states)
        this._runTimeout = setTimeout(() => this.run(), 1000 / 60)
    }

    stop(){
        super.stop()
        clearTimeout(this._runTimeout)
        for(const index in this._vibrationIntervals){
            clearInterval(this._vibrationIntervals[index])
        }
    }

    requestStates(){
        const gamepads = this.connectedGamepads()
        const active = this.localCoopEnabled ? gamepads.slice(0, 4) : gamepads.slice(0, 1)
        return active.map((gamepad, index) => {
            const state = this.mapStateLabels(gamepad.buttons, gamepad.axes)
            state.GamepadIndex = index
            return state
        })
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
            if(! actuator){
                return
            }

            const effect = { startDelay: 0, duration: duration, strongMagnitude: leftMotor, weakMagnitude: rightMotor, leftTrigger: leftTrigger, rightTrigger: rightTrigger }
            if(actuator.type === 'dual-rumble'){
                // No trigger motors: blend the trigger rumble into the weak motor (same as the library)
                const intensityRumble = rightMotor < .6 ? (.6 - rightMotor) / 2 : 0
                const intensityTriggers = (leftTrigger + rightTrigger) / 4
                effect.weakMagnitude = Math.min(1, rightMotor + Math.min(intensityRumble, intensityTriggers))
                effect.leftTrigger = 0
                effect.rightTrigger = 0
            }
            Promise.resolve(actuator.playEffect(actuator.type, effect)).catch(() => {
                // Defensive fallback for actuators that reject trigger-rumble fields
                if (effect.leftTrigger > 0 || effect.rightTrigger > 0) {
                    Promise.resolve(actuator.playEffect(actuator.type, {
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
