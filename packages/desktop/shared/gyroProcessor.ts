import type { GyroAngularVelocity } from './gyroProtocol'

export type GyroMode = 'off' | 'right_stick' | 'mouse'
export type GyroActivation = 'always' | 'left_trigger' | 'right_trigger' | 'left_or_right_trigger' | 'left_bumper'
export type GyroYawAxis = 'auto' | 'yaw' | 'roll' | 'combined'

export interface GyroConfig {
    mode: GyroMode
    activation: GyroActivation
    yawAxis: GyroYawAxis
    swapAxes: boolean
    sensitivity: number
    deadzone: number
    smoothing: number
    invertX: boolean
    invertY: boolean
}

export const DEFAULT_GYRO_CONFIG: GyroConfig = {
    mode: 'off',
    activation: 'left_trigger',
    yawAxis: 'auto',
    swapAxes: false,
    sensitivity: 100,
    deadzone: 2,
    smoothing: 20,
    invertX: false,
    invertY: false,
}

const VALID_MODES = new Set<string>(['off', 'right_stick', 'mouse'])
const VALID_YAW_AXES = new Set<string>(['auto', 'yaw', 'roll', 'combined'])
const VALID_ACTIVATIONS = new Set<string>([
    'always',
    'left_trigger',
    'right_trigger',
    'left_or_right_trigger',
    'left_bumper',
])

export function normalizeGyroYawAxis(value: unknown): GyroYawAxis {
    if (typeof value === 'string' && VALID_YAW_AXES.has(value)) {
        return value as GyroYawAxis
    }
    return DEFAULT_GYRO_CONFIG.yawAxis
}

export function normalizeGyroMode(value: unknown): GyroMode {
    if (typeof value === 'string' && VALID_MODES.has(value)) {
        return value as GyroMode
    }
    return DEFAULT_GYRO_CONFIG.mode
}

export function normalizeGyroActivation(value: unknown): GyroActivation {
    if (typeof value === 'string' && VALID_ACTIVATIONS.has(value)) {
        return value as GyroActivation
    }
    return DEFAULT_GYRO_CONFIG.activation
}

export function clampGyroSensitivity(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return DEFAULT_GYRO_CONFIG.sensitivity
    }
    return Math.max(10, Math.min(300, Math.round(value)))
}

export function clampGyroDeadzone(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return DEFAULT_GYRO_CONFIG.deadzone
    }
    return Math.max(0, Math.min(15, Math.round(value * 10) / 10))
}

export function clampGyroSmoothing(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return DEFAULT_GYRO_CONFIG.smoothing
    }
    return Math.max(0, Math.min(80, Math.round(value)))
}

export function sanitizeGyroConfig(raw: Partial<Record<string, unknown>> | undefined): GyroConfig {
    if (!raw || typeof raw !== 'object') {
        return { ...DEFAULT_GYRO_CONFIG }
    }
    return {
        mode: normalizeGyroMode(raw.mode ?? raw.input_gyro_mode),
        activation: normalizeGyroActivation(raw.activation ?? raw.input_gyro_activation),
        yawAxis: normalizeGyroYawAxis(raw.yawAxis ?? raw.input_gyro_yaw_axis),
        swapAxes: Boolean(raw.swapAxes ?? raw.input_gyro_swap_axes),
        sensitivity: clampGyroSensitivity(raw.sensitivity ?? raw.input_gyro_sensitivity),
        deadzone: clampGyroDeadzone(raw.deadzone ?? raw.input_gyro_deadzone),
        smoothing: clampGyroSmoothing(raw.smoothing ?? raw.input_gyro_smoothing),
        invertX: Boolean(raw.invertX ?? raw.input_gyro_invert_x),
        invertY: Boolean(raw.invertY ?? raw.input_gyro_invert_y),
    }
}

export function resolveGyroAxes(
    sample: GyroAngularVelocity,
    yawAxis: GyroYawAxis,
    swapAxes: boolean,
): { yaw: number; pitch: number } {
    let rawYaw = sample.yawDegPerSec
    if (yawAxis === 'roll') {
        rawYaw = sample.rollDegPerSec
    } else if (yawAxis === 'combined') {
        rawYaw = sample.yawDegPerSec + sample.rollDegPerSec
    } else if (yawAxis === 'auto' && sample.gravity) {
        const { y, z } = sample.gravity
        if (Number.isFinite(y) && Number.isFinite(z)) {
            const yzMag = Math.hypot(y, z)
            if (yzMag >= 2.0) {
                rawYaw = sample.yawDegPerSec * (y / yzMag) + sample.rollDegPerSec * (z / yzMag)
            }
        }
    }
    const rawPitch = sample.pitchDegPerSec
    if (swapAxes) {
        return { yaw: rawPitch, pitch: rawYaw }
    }
    return { yaw: rawYaw, pitch: rawPitch }
}

export function isGyroActiveForState(
    state: { LeftTrigger?: number; RightTrigger?: number; LeftShoulder?: number } | undefined,
    activation: GyroActivation,
): boolean {
    if (activation === 'always') {
        return true
    }
    if (!state) {
        return false
    }
    switch (activation) {
        case 'left_trigger':
            return (state.LeftTrigger ?? 0) >= 0.25
        case 'right_trigger':
            return (state.RightTrigger ?? 0) >= 0.25
        case 'left_or_right_trigger':
            return (state.LeftTrigger ?? 0) >= 0.25 || (state.RightTrigger ?? 0) >= 0.25
        case 'left_bumper':
            return (state.LeftShoulder ?? 0) >= 0.5
        default:
            return false
    }
}

export interface GyroOutput {
    stickX: number
    stickY: number
    mouseX: number
    mouseY: number
}

const PIXELS_PER_DEG = 1.6
const RIGHT_STICK_FULL_DEG_PER_SEC = 120

export class GyroProcessor {
    private smoothYaw = 0
    private smoothPitch = 0
    private remX = 0
    private remY = 0
    private biasYaw = 0
    private biasPitch = 0
    private stationaryMs = 0

    reset(): void {
        this.smoothYaw = 0
        this.smoothPitch = 0
        this.remX = 0
        this.remY = 0
    }

    calibrate(sample: GyroAngularVelocity, config: GyroConfig = DEFAULT_GYRO_CONFIG): void {
        const mapped = resolveGyroAxes(sample, config.yawAxis, config.swapAxes)
        this.biasYaw = Math.max(-10, Math.min(10, mapped.yaw))
        this.biasPitch = Math.max(-10, Math.min(10, mapped.pitch))
    }

    process(
        sample: GyroAngularVelocity,
        dtSec: number,
        config: GyroConfig,
        active: boolean,
    ): GyroOutput {
        const clampedDt = Math.max(0.001, Math.min(0.1, Number.isFinite(dtSec) ? dtSec : 1 / 60))
        const mapped = resolveGyroAxes(sample, config.yawAxis, config.swapAxes)

        // Gentle stationary drift tracking
        const rawMag = Math.hypot(mapped.yaw, mapped.pitch)
        if (rawMag <= Math.max(config.deadzone, 2.5)) {
            this.stationaryMs += clampedDt * 1000
            if (this.stationaryMs >= 1500) {
                this.biasYaw = Math.max(-5, Math.min(5, this.biasYaw * 0.98 + mapped.yaw * 0.02))
                this.biasPitch = Math.max(-5, Math.min(5, this.biasPitch * 0.98 + mapped.pitch * 0.02))
            }
        } else {
            this.stationaryMs = 0
        }

        if (!active || config.mode === 'off') {
            this.reset()
            return { stickX: 0, stickY: 0, mouseX: 0, mouseY: 0 }
        }

        let yaw = mapped.yaw - this.biasYaw
        let pitch = mapped.pitch - this.biasPitch

        const mag = Math.hypot(yaw, pitch)
        if (mag <= config.deadzone || mag === 0) {
            yaw = 0
            pitch = 0
        } else if (config.deadzone > 0) {
            const scale = (mag - config.deadzone) / mag
            yaw *= scale
            pitch *= scale
        }

        if (config.invertX) yaw = -yaw
        if (config.invertY) pitch = -pitch

        const alpha = 1 - (config.smoothing / 100) * 0.85
        this.smoothYaw += alpha * (yaw - this.smoothYaw)
        this.smoothPitch += alpha * (pitch - this.smoothPitch)

        const sens = config.sensitivity / 100

        if (config.mode === 'right_stick') {
            const stickX = Math.max(-1, Math.min(1, (this.smoothYaw * sens) / RIGHT_STICK_FULL_DEG_PER_SEC))
            const stickY = Math.max(-1, Math.min(1, (this.smoothPitch * sens) / RIGHT_STICK_FULL_DEG_PER_SEC))
            return { stickX, stickY, mouseX: 0, mouseY: 0 }
        }

        const exactX = this.smoothYaw * clampedDt * PIXELS_PER_DEG * sens * 10 + this.remX
        const exactY = this.smoothPitch * clampedDt * PIXELS_PER_DEG * sens * 10 + this.remY
        const mouseX = Math.sign(exactX) * Math.round(Math.abs(exactX))
        const mouseY = Math.sign(exactY) * Math.round(Math.abs(exactY))
        this.remX = exactX - mouseX
        this.remY = exactY - mouseY

        return { stickX: 0, stickY: 0, mouseX, mouseY }
    }
}
