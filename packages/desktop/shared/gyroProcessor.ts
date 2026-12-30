import type { GyroAngularVelocity } from './gyroProtocol'

export type GyroMode = 'off' | 'right_stick' | 'mouse'
export type GyroActivation = 'always' | 'left_trigger' | 'right_trigger' | 'left_or_right_trigger' | 'left_bumper'
export type GyroYawAxis = 'auto' | 'player_space' | 'yaw' | 'roll' | 'combined'

export interface GyroBias {
    biasYaw: number
    biasPitch: number
    biasRoll: number
}

export interface GyroConfig {
    mode: GyroMode
    activation: GyroActivation
    yawAxis: GyroYawAxis
    swapAxes: boolean
    sensitivity: number
    deadzone: number
    antiDeadzone: number
    smoothing: number
    invertX: boolean
    invertY: boolean
    biasYaw: number
    biasPitch: number
    biasRoll: number
}

export const DEFAULT_GYRO_CONFIG: GyroConfig = {
    mode: 'off',
    activation: 'left_trigger',
    yawAxis: 'auto',
    swapAxes: false,
    sensitivity: 100,
    deadzone: 2,
    antiDeadzone: 12,
    smoothing: 20,
    invertX: false,
    invertY: false,
    biasYaw: 0,
    biasPitch: 0,
    biasRoll: 0,
}

const VALID_MODES = new Set<string>(['off', 'right_stick', 'mouse'])
const VALID_YAW_AXES = new Set<string>(['auto', 'player_space', 'yaw', 'roll', 'combined'])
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

export function clampGyroAntiDeadzone(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return DEFAULT_GYRO_CONFIG.antiDeadzone
    }
    return Math.max(0, Math.min(35, Math.round(value)))
}

export function clampGyroSmoothing(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return DEFAULT_GYRO_CONFIG.smoothing
    }
    return Math.max(0, Math.min(80, Math.round(value)))
}

export function clampGyroBias(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return 0
    }
    return Math.max(-20, Math.min(20, Math.round(value * 100) / 100))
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
        antiDeadzone: clampGyroAntiDeadzone(raw.antiDeadzone ?? raw.input_gyro_anti_deadzone),
        smoothing: clampGyroSmoothing(raw.smoothing ?? raw.input_gyro_smoothing),
        invertX: Boolean(raw.invertX ?? raw.input_gyro_invert_x),
        invertY: Boolean(raw.invertY ?? raw.input_gyro_invert_y),
        biasYaw: clampGyroBias(raw.biasYaw ?? raw.input_gyro_bias_yaw),
        biasPitch: clampGyroBias(raw.biasPitch ?? raw.input_gyro_bias_pitch),
        biasRoll: clampGyroBias(raw.biasRoll ?? raw.input_gyro_bias_roll),
    }
}

function smoothGravitySign(v: number): number {
    if (!Number.isFinite(v)) {
        return 1
    }
    if (v >= -3.0) {
        return 1
    }
    if (v <= -6.0) {
        return -1
    }
    return (v + 4.5) / 1.5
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
        rawYaw = sample.yawDegPerSec + sample.rollDegPerSec * 0.85
    } else if (yawAxis === 'player_space') {
        if (sample.gravity) {
            const { y, z } = sample.gravity
            if (Number.isFinite(y) && Number.isFinite(z)) {
                const yzMag = Math.hypot(y, z)
                if (yzMag >= 2.0) {
                    const worldYaw = sample.yawDegPerSec * (y / yzMag) + sample.rollDegPerSec * (z / yzMag)
                    const total = Math.hypot(sample.yawDegPerSec, sample.rollDegPerSec)
                    rawYaw = Math.sign(worldYaw) * Math.min(Math.abs(worldYaw) * 1.41, total)
                }
            }
        }
    } else if (yawAxis === 'auto' && sample.gravity) {
        // Smart Handheld Combined: smooth gravity sign transition avoids flips around -4.5 m/s^2,
        // keeps roll active even under brief low-YZ acceleration spikes, and preserves dominant-axis aim
        // when natural wrist movement introduces opposing yaw/roll coupling.
        const { y, z } = sample.gravity
        if (Number.isFinite(y) && Number.isFinite(z)) {
            const yzMag = Math.hypot(y, z)
            const signY = smoothGravitySign(y)
            const signZ = smoothGravitySign(z)
            const wy = yzMag >= 2.0 ? signY * Math.max(0.75, Math.abs(y) / yzMag) : signY * 0.75
            const wz = yzMag >= 2.0 ? signZ * Math.max(0.75, Math.abs(z) / yzMag) : signZ * 0.75
            const yc = sample.yawDegPerSec * wy
            const rc = sample.rollDegPerSec * wz
            let combined: number
            if (yc * rc >= 0) {
                combined = yc + rc
            } else {
                const absY = Math.abs(yc)
                const absR = Math.abs(rc)
                const dom = absY >= absR ? yc : rc
                const dominance = Math.abs(absY - absR) / (absY + absR)
                combined = (yc + rc) + dom * dominance * 0.65
            }
            const cap = Math.hypot(sample.yawDegPerSec, sample.rollDegPerSec) * 1.25
            rawYaw = Math.sign(combined) * Math.min(Math.abs(combined), cap)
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
const RIGHT_STICK_FULL_DEG_PER_SEC = 100
const STILLNESS_MAX_ABS_DPS = 4.5
const STILLNESS_MAX_SPREAD_DPS = 0.65
const STILLNESS_MAX_GRAVITY_SPREAD = 0.25
const STILLNESS_WINDOW_MS = 1000
const STILLNESS_MIN_SAMPLES = 15
const AUTO_BIAS_CLAMP = 15

interface StillnessWindow {
    elapsedMs: number
    count: number
    minY: number
    maxY: number
    sumY: number
    minP: number
    maxP: number
    sumP: number
    minR: number
    maxR: number
    sumR: number
    minGx: number
    maxGx: number
    minGy: number
    maxGy: number
    minGz: number
    maxGz: number
}

function emptyStillnessWindow(): StillnessWindow {
    return {
        elapsedMs: 0,
        count: 0,
        minY: Infinity,
        maxY: -Infinity,
        sumY: 0,
        minP: Infinity,
        maxP: -Infinity,
        sumP: 0,
        minR: Infinity,
        maxR: -Infinity,
        sumR: 0,
        minGx: Infinity,
        maxGx: -Infinity,
        minGy: Infinity,
        maxGy: -Infinity,
        minGz: Infinity,
        maxGz: -Infinity,
    }
}

export class GyroProcessor {
    private smoothYaw = 0
    private smoothPitch = 0
    private remX = 0
    private remY = 0
    private autoBiasYaw = 0
    private autoBiasPitch = 0
    private autoBiasRoll = 0
    private autoBiasLocked = false
    private filteredGravity: { x: number; y: number; z: number } | undefined = undefined
    private stillness: StillnessWindow = emptyStillnessWindow()

    reset(): void {
        this.smoothYaw = 0
        this.smoothPitch = 0
        this.remX = 0
        this.remY = 0
    }

    resetAutoBias(): void {
        this.autoBiasYaw = 0
        this.autoBiasPitch = 0
        this.autoBiasRoll = 0
        this.autoBiasLocked = false
        this.filteredGravity = undefined
        this.stillness = emptyStillnessWindow()
    }

    private updateFilteredGravity(
        gravity: { x: number; y: number; z: number } | undefined,
        dtSec: number,
    ): { x: number; y: number; z: number } | undefined {
        if (
            !gravity
            || !Number.isFinite(gravity.x)
            || !Number.isFinite(gravity.y)
            || !Number.isFinite(gravity.z)
        ) {
            return undefined
        }
        const aMag = Math.hypot(gravity.x, gravity.y, gravity.z)
        if (!this.filteredGravity) {
            if (aMag >= 2.0) {
                this.filteredGravity = { x: gravity.x, y: gravity.y, z: gravity.z }
            }
            return this.filteredGravity ?? gravity
        }
        if (aMag >= 6.5 && aMag <= 13.5) {
            const gAlpha = 1 - Math.exp(-dtSec / 0.18)
            this.filteredGravity.x += gAlpha * (gravity.x - this.filteredGravity.x)
            this.filteredGravity.y += gAlpha * (gravity.y - this.filteredGravity.y)
            this.filteredGravity.z += gAlpha * (gravity.z - this.filteredGravity.z)
        }
        return this.filteredGravity
    }

    getAutoBias(): GyroBias {
        return {
            biasYaw: this.autoBiasYaw,
            biasPitch: this.autoBiasPitch,
            biasRoll: this.autoBiasRoll,
        }
    }

    calibrate(sample: GyroAngularVelocity): GyroBias {
        this.resetAutoBias()
        this.reset()
        return {
            biasYaw: clampGyroBias(sample.yawDegPerSec),
            biasPitch: clampGyroBias(sample.pitchDegPerSec),
            biasRoll: clampGyroBias(sample.rollDegPerSec),
        }
    }

    private updateAutoBias(
        ry: number,
        rp: number,
        rr: number,
        dtSec: number,
        gravity?: { x: number; y: number; z: number },
    ): void {
        if (
            Math.abs(ry) > STILLNESS_MAX_ABS_DPS
            || Math.abs(rp) > STILLNESS_MAX_ABS_DPS
            || Math.abs(rr) > STILLNESS_MAX_ABS_DPS
        ) {
            this.stillness = emptyStillnessWindow()
            return
        }

        const w = this.stillness
        w.minY = Math.min(w.minY, ry)
        w.maxY = Math.max(w.maxY, ry)
        w.minP = Math.min(w.minP, rp)
        w.maxP = Math.max(w.maxP, rp)
        w.minR = Math.min(w.minR, rr)
        w.maxR = Math.max(w.maxR, rr)

        const hasGrav = Boolean(
            gravity
            && Number.isFinite(gravity.x)
            && Number.isFinite(gravity.y)
            && Number.isFinite(gravity.z),
        )
        if (hasGrav && gravity) {
            w.minGx = Math.min(w.minGx, gravity.x)
            w.maxGx = Math.max(w.maxGx, gravity.x)
            w.minGy = Math.min(w.minGy, gravity.y)
            w.maxGy = Math.max(w.maxGy, gravity.y)
            w.minGz = Math.min(w.minGz, gravity.z)
            w.maxGz = Math.max(w.maxGz, gravity.z)
        }

        const gravMoved = hasGrav && (
            (w.maxGx - w.minGx) > STILLNESS_MAX_GRAVITY_SPREAD
            || (w.maxGy - w.minGy) > STILLNESS_MAX_GRAVITY_SPREAD
            || (w.maxGz - w.minGz) > STILLNESS_MAX_GRAVITY_SPREAD
        )

        if (
            gravMoved
            || (w.maxY - w.minY) > STILLNESS_MAX_SPREAD_DPS
            || (w.maxP - w.minP) > STILLNESS_MAX_SPREAD_DPS
            || (w.maxR - w.minR) > STILLNESS_MAX_SPREAD_DPS
        ) {
            this.stillness = {
                elapsedMs: dtSec * 1000,
                count: 1,
                minY: ry,
                maxY: ry,
                sumY: ry,
                minP: rp,
                maxP: rp,
                sumP: rp,
                minR: rr,
                maxR: rr,
                sumR: rr,
                minGx: hasGrav && gravity ? gravity.x : Infinity,
                maxGx: hasGrav && gravity ? gravity.x : -Infinity,
                minGy: hasGrav && gravity ? gravity.y : Infinity,
                maxGy: hasGrav && gravity ? gravity.y : -Infinity,
                minGz: hasGrav && gravity ? gravity.z : Infinity,
                maxGz: hasGrav && gravity ? gravity.z : -Infinity,
            }
            return
        }

        w.sumY += ry
        w.sumP += rp
        w.sumR += rr
        w.count += 1
        w.elapsedMs += dtSec * 1000

        if (w.elapsedMs >= STILLNESS_WINDOW_MS && w.count >= STILLNESS_MIN_SAMPLES) {
            const meanY = w.sumY / w.count
            const meanP = w.sumP / w.count
            const meanR = w.sumR / w.count
            const blend = this.autoBiasLocked ? 0.25 : 0.85
            this.autoBiasYaw = Math.max(-AUTO_BIAS_CLAMP, Math.min(AUTO_BIAS_CLAMP, this.autoBiasYaw * (1 - blend) + meanY * blend))
            this.autoBiasPitch = Math.max(-AUTO_BIAS_CLAMP, Math.min(AUTO_BIAS_CLAMP, this.autoBiasPitch * (1 - blend) + meanP * blend))
            this.autoBiasRoll = Math.max(-AUTO_BIAS_CLAMP, Math.min(AUTO_BIAS_CLAMP, this.autoBiasRoll * (1 - blend) + meanR * blend))
            this.autoBiasLocked = true
            this.stillness = emptyStillnessWindow()
        }
    }

    process(
        sample: GyroAngularVelocity,
        dtSec: number,
        config: GyroConfig,
        active: boolean,
    ): GyroOutput {
        const clampedDt = Math.max(0.001, Math.min(0.1, Number.isFinite(dtSec) ? dtSec : 1 / 60))

        // Subtract user-calibrated 3-axis bias BEFORE stillness tracking & axis resolution
        // so switching yawAxis/swapAxes preserves calibration seamlessly.
        const residualYaw = sample.yawDegPerSec - (config.biasYaw || 0)
        const residualPitch = sample.pitchDegPerSec - (config.biasPitch || 0)
        const residualRoll = sample.rollDegPerSec - (config.biasRoll || 0)

        const hasManualBias = (config.biasYaw !== 0 || config.biasPitch !== 0 || config.biasRoll !== 0)
        const aimingWithTrigger = active && config.activation !== 'always'

        if (hasManualBias) {
            if (this.autoBiasYaw !== 0 || this.autoBiasPitch !== 0 || this.autoBiasRoll !== 0 || this.autoBiasLocked) {
                this.resetAutoBias()
            }
        } else if (aimingWithTrigger) {
            // Never learn drift bias while the player is actively holding the aim trigger
            this.stillness = emptyStillnessWindow()
        } else {
            this.updateAutoBias(residualYaw, residualPitch, residualRoll, clampedDt, sample.gravity)
        }

        const effectiveGravity = this.updateFilteredGravity(sample.gravity, clampedDt)

        if (!active || config.mode === 'off') {
            this.reset()
            return { stickX: 0, stickY: 0, mouseX: 0, mouseY: 0 }
        }

        const correctedSample: GyroAngularVelocity = {
            yawDegPerSec: residualYaw - this.autoBiasYaw,
            pitchDegPerSec: residualPitch - this.autoBiasPitch,
            rollDegPerSec: residualRoll - this.autoBiasRoll,
            gravity: effectiveGravity,
            rawDegPerSec: sample.rawDegPerSec,
        }
        const mapped = resolveGyroAxes(correctedSample, config.yawAxis, config.swapAxes)

        let yaw = mapped.yaw
        let pitch = mapped.pitch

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
            const nx = (this.smoothYaw * sens) / RIGHT_STICK_FULL_DEG_PER_SEC
            const ny = (this.smoothPitch * sens) / RIGHT_STICK_FULL_DEG_PER_SEC
            const outInputMag = Math.hypot(nx, ny)
            if (outInputMag <= 0) {
                return { stickX: 0, stickY: 0, mouseX: 0, mouseY: 0 }
            }
            const clampedMag = Math.min(1, outInputMag)
            const anti = Math.max(0, Math.min(0.35, (config.antiDeadzone ?? 0) / 100))
            const ramp = Math.min(1, clampedMag / 0.05)
            const outMag = Math.min(1, clampedMag + anti * ramp * (1 - clampedMag))
            return {
                stickX: (nx / outInputMag) * outMag,
                stickY: (ny / outInputMag) * outMag,
                mouseX: 0,
                mouseY: 0,
            }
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
