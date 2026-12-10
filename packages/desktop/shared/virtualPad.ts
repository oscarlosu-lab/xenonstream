// Virtual controller built from keyboard and mouse events (Keyboard to Gamepad mode).
//
// Input handlers only record events with their timestamps; the controller state is computed when it is read
// (sample(now)). Ramps, smoothing and windows advance by real elapsed time, so the result does not depend on the
// monitor refresh, the mouse polling rate or how often the state is read. No timers, no queues.
// Pure logic: no DOM, no Electron, so it can be unit tested.

/** A release is held back until the press has been read once and has lasted at least this long. */
export const MIN_PRESS_MS = 50
/** Mouse speed is measured over this sliding time window. */
export const MOUSE_WINDOW_MS = 25
/** A wheel notch is a press of this length. */
export const WHEEL_PULSE_MS = 90
/** Values below this snap to exactly 0, so the stick never drifts. */
export const SNAP_EPSILON = 0.002
/** Mouse speed (px/ms) that reaches full deflection at the default sensitivity (before the curve). */
export const FULL_SPEED_PX_PER_MS = 1
/** Mouse travel (px) from centre to full lock in steering mode at the default sensitivity. */
export const STEER_FULL_LOCK_PX = 300
/** Sensitivity on the 1-100 scale that the two constants above refer to. */
export const DEFAULT_MOUSE_SENSITIVITY = 50

export const PAD_BUTTONS = [
    'A', 'B', 'X', 'Y',
    'DPadUp', 'DPadDown', 'DPadLeft', 'DPadRight',
    'LeftShoulder', 'RightShoulder',
    'View', 'Menu', 'Nexus',
    'LeftThumb', 'RightThumb',
] as const
export const PAD_TRIGGERS = ['LeftTrigger', 'RightTrigger'] as const
export const PAD_STICK_DIRECTIONS = [
    'LeftStickUp', 'LeftStickDown', 'LeftStickLeft', 'LeftStickRight',
    'RightStickUp', 'RightStickDown', 'RightStickLeft', 'RightStickRight',
] as const
/** Actions of XenonStream itself: hold Precision to slow the sticks, SteerCenter recentres the mouse wheel. */
export const PAD_SPECIAL_ACTIONS = ['Precision', 'SteerCenter'] as const

export type PadButton = typeof PAD_BUTTONS[number]
export type PadTrigger = typeof PAD_TRIGGERS[number]
export type PadStickDirection = typeof PAD_STICK_DIRECTIONS[number]
export type PadSpecialAction = typeof PAD_SPECIAL_ACTIONS[number]
export type PadControl = PadButton | PadTrigger | PadStickDirection | PadSpecialAction

export const PAD_CONTROLS: readonly PadControl[] = [...PAD_BUTTONS, ...PAD_TRIGGERS, ...PAD_STICK_DIRECTIONS, ...PAD_SPECIAL_ACTIONS]
const PAD_CONTROL_SET = new Set<string>(PAD_CONTROLS)
const BUTTON_SET = new Set<string>(PAD_BUTTONS)
const TRIGGER_SET = new Set<string>(PAD_TRIGGERS)
const STICK_SET = new Set<string>(PAD_STICK_DIRECTIONS)
/** Games treat these as modifiers: in a combo they are pressed first. */
const COMBO_FIRST = new Set<string>(['LeftTrigger', 'RightTrigger', 'LeftShoulder', 'RightShoulder'])

export function isPadControl(value: unknown): value is PadControl {
    return typeof value === 'string' && PAD_CONTROL_SET.has(value)
}

/** Key and button codes: KeyboardEvent.code, or Mouse0..Mouse4 / WheelUp / WheelDown for the mouse. */
export type Bindings = Record<string, PadControl[]>

export type MouseMode = 'off' | 'camera' | 'steering'

export interface MouseShape {
    /** 1-100, 50 = default speed. */
    sensitivity: number
    /** Exponent applied to the magnitude, 0.5-3. */
    curve: number
    /** Dead-zone push, 0-0.4: any movement gives at least this much. */
    push: number
    /** Exponential smoothing time constant in ms, 0-60 (camera mode). */
    smoothingMs: number
    invertY: boolean
    /** Vertical speed relative to horizontal, 0.5-2. */
    yRatio: number
    /** Steering: time constant of the return to centre in ms, 0 = stays where it is left. */
    steerReturnMs: number
}

export interface FeelConfig {
    /** Ease-out time of the stick directions in ms, 0 = instant. */
    stickRampMs: number
    /** Ease-out time of the triggers in ms, 0 = instant. */
    triggerRampMs: number
    /** Precision key: sticks and triggers scaled to this percentage, 20-80. */
    precisionPercent: number
    /** A key bound to a trigger/bumper plus something else presses the rest after this delay in ms, 0-300. */
    comboDelayMs: number
}

export interface VirtualPadConfig {
    bindings: Bindings
    mouseMode: MouseMode
    mouse: MouseShape
    feel: FeelConfig
}

export const DEFAULT_MOUSE_SHAPE: MouseShape = {
    sensitivity: DEFAULT_MOUSE_SENSITIVITY,
    curve: 1.3,
    push: 0.15,
    smoothingMs: 8,
    invertY: false,
    yRatio: 1,
    steerReturnMs: 0,
}

export const DEFAULT_FEEL: FeelConfig = {
    stickRampMs: 0,
    triggerRampMs: 0,
    precisionPercent: 50,
    comboDelayMs: 80,
}

export interface PadState {
    GamepadIndex: number
    A: number; B: number; X: number; Y: number
    DPadUp: number; DPadDown: number; DPadLeft: number; DPadRight: number
    LeftShoulder: number; RightShoulder: number
    LeftTrigger: number; RightTrigger: number
    View: number; Menu: number; Nexus: number
    LeftThumb: number; RightThumb: number
    LeftThumbXAxis: number; LeftThumbYAxis: number
    RightThumbXAxis: number; RightThumbYAxis: number
}

export function neutralPadState(): PadState {
    return {
        GamepadIndex: 0,
        A: 0, B: 0, X: 0, Y: 0,
        DPadUp: 0, DPadDown: 0, DPadLeft: 0, DPadRight: 0,
        LeftShoulder: 0, RightShoulder: 0,
        LeftTrigger: 0, RightTrigger: 0,
        View: 0, Menu: 0, Nexus: 0,
        LeftThumb: 0, RightThumb: 0,
        LeftThumbXAxis: 0, LeftThumbYAxis: 0,
        RightThumbXAxis: 0, RightThumbYAxis: 0,
    }
}

// ---------------------------------------------------------------------------------------------------------------
// Clamping helpers

function clampNumber(value: unknown, min: number, max: number, fallback: number, step = 0): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return fallback
    }
    const clamped = Math.max(min, Math.min(max, value))
    return step > 0 ? Math.round(clamped / step) * step : clamped
}

export const clampMouseSensitivity = (v: unknown) => clampNumber(v, 1, 100, DEFAULT_MOUSE_SHAPE.sensitivity, 1)
export const clampCurve = (v: unknown) => Number(clampNumber(v, 0.5, 3, DEFAULT_MOUSE_SHAPE.curve, 0.05).toFixed(2))
export const clampPush = (v: unknown) => Number(clampNumber(v, 0, 0.4, DEFAULT_MOUSE_SHAPE.push, 0.01).toFixed(2))
export const clampSmoothingMs = (v: unknown) => clampNumber(v, 0, 60, DEFAULT_MOUSE_SHAPE.smoothingMs, 1)
export const clampYRatio = (v: unknown) => Number(clampNumber(v, 0.5, 2, DEFAULT_MOUSE_SHAPE.yRatio, 0.05).toFixed(2))
export const clampSteerReturnMs = (v: unknown) => clampNumber(v, 0, 2000, DEFAULT_MOUSE_SHAPE.steerReturnMs, 10)
export const clampRampMs = (v: unknown) => clampNumber(v, 0, 300, 0, 5)
export const clampPrecisionPercent = (v: unknown) => clampNumber(v, 20, 80, DEFAULT_FEEL.precisionPercent, 1)
export const clampComboDelayMs = (v: unknown) => clampNumber(v, 0, 300, DEFAULT_FEEL.comboDelayMs, 5)

export function normalizeMouseMode(value: unknown): MouseMode {
    return value === 'camera' || value === 'steering' || value === 'off' ? value : 'off'
}

export function sanitizeMouseShape(raw: Partial<Record<keyof MouseShape, unknown>> | undefined): MouseShape {
    const src = raw || {}
    return {
        sensitivity: clampMouseSensitivity(src.sensitivity),
        curve: clampCurve(src.curve),
        push: clampPush(src.push),
        smoothingMs: clampSmoothingMs(src.smoothingMs),
        invertY: src.invertY === true,
        yRatio: clampYRatio(src.yRatio),
        steerReturnMs: clampSteerReturnMs(src.steerReturnMs),
    }
}

export function sanitizeFeel(raw: Partial<Record<keyof FeelConfig, unknown>> | undefined): FeelConfig {
    const src = raw || {}
    return {
        stickRampMs: clampRampMs(src.stickRampMs),
        triggerRampMs: clampRampMs(src.triggerRampMs),
        precisionPercent: clampPrecisionPercent(src.precisionPercent),
        comboDelayMs: clampComboDelayMs(src.comboDelayMs),
    }
}

const CODE_PATTERN = /^[A-Za-z][A-Za-z0-9]{0,31}$/
export const MAX_BINDING_KEYS = 160
export const MAX_CONTROLS_PER_KEY = 4

/** Keep only valid codes and known controls, without duplicates. */
export function sanitizeBindings(raw: unknown): Bindings {
    const result: Bindings = {}
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return result
    }
    let count = 0
    for (const [code, value] of Object.entries(raw as Record<string, unknown>)) {
        if (count >= MAX_BINDING_KEYS) {
            break
        }
        if (!CODE_PATTERN.test(code)) {
            continue
        }
        const list = Array.isArray(value) ? value : [value]
        const controls: PadControl[] = []
        for (const control of list) {
            if (isPadControl(control) && !controls.includes(control) && controls.length < MAX_CONTROLS_PER_KEY) {
                controls.push(control)
            }
        }
        if (controls.length > 0) {
            result[code] = controls
            count++
        }
    }
    return result
}

// ---------------------------------------------------------------------------------------------------------------
// Shaping

/** Magnitude after curve and dead-zone push: 0 stays 0, anything else lands in [push, 1]. */
export function shapeMagnitude(m: number, curve: number, push: number): number {
    if (!(m > 0)) {
        return 0
    }
    const mc = Math.min(1, m)
    return push + (1 - push) * Math.pow(mc, curve)
}

/** Sensitivity factor relative to the default (50 -> 1). */
export function sensitivityScale(sensitivity: number): number {
    return clampMouseSensitivity(sensitivity) / DEFAULT_MOUSE_SENSITIVITY
}

/**
 * Turn a mouse speed (px/ms) into a stick position. Radial: the direction is kept, only the magnitude is shaped.
 * Y follows screen coordinates (down is positive), like the stick axes the player sends.
 */
export function shapeMouseSpeed(vx: number, vy: number, shape: MouseShape): { x: number; y: number } {
    const k = sensitivityScale(shape.sensitivity) / FULL_SPEED_PX_PER_MS
    const x = vx * k
    let y = vy * k * shape.yRatio
    if (shape.invertY) {
        y = -y
    }
    const m = Math.hypot(x, y)
    if (!(m > 0)) {
        return { x: 0, y: 0 }
    }
    const shaped = shapeMagnitude(m, shape.curve, shape.push)
    return { x: (x / m) * shaped, y: (y / m) * shaped }
}

function snap(value: number): number {
    return Math.abs(value) < SNAP_EPSILON ? 0 : value
}

function clampAxis(value: number): number {
    return Math.max(-1, Math.min(1, value))
}

// ---------------------------------------------------------------------------------------------------------------
// Mouse camera: speed over a sliding window -> right stick

interface MouseSample {
    t: number
    dx: number
    dy: number
}

const MOUSE_BUFFER_MAX = 1024

export class MouseCamera {
    private buffer: MouseSample[] = []
    private sx = 0
    private sy = 0
    private lastT: number | null = null

    record(t: number, dx: number, dy: number) {
        if (!Number.isFinite(t) || !Number.isFinite(dx) || !Number.isFinite(dy)) {
            return
        }
        this.buffer.push({ t, dx, dy })
        if (this.buffer.length > MOUSE_BUFFER_MAX) {
            this.buffer.splice(0, this.buffer.length - MOUSE_BUFFER_MAX)
        }
    }

    /** Average speed (px/ms) of the movement recorded in (now - window, now]. */
    velocity(now: number, windowMs = MOUSE_WINDOW_MS): { vx: number; vy: number } {
        const from = now - windowMs
        let firstKept = 0
        while (firstKept < this.buffer.length && this.buffer[firstKept].t <= from) {
            firstKept++
        }
        if (firstKept > 0) {
            this.buffer.splice(0, firstKept)
        }
        let sumX = 0
        let sumY = 0
        for (const sample of this.buffer) {
            // Event timestamps can arrive slightly out of order: count only those inside the window
            if (sample.t > from && sample.t <= now) {
                sumX += sample.dx
                sumY += sample.dy
            }
        }
        return { vx: sumX / windowMs, vy: sumY / windowMs }
    }

    sample(now: number, shape: MouseShape): { x: number; y: number } {
        const { vx, vy } = this.velocity(now)
        const target = shapeMouseSpeed(vx, vy, shape)
        const tau = clampSmoothingMs(shape.smoothingMs)
        if (this.lastT === null || tau <= 0) {
            this.sx = target.x
            this.sy = target.y
        } else {
            const dt = Math.max(0, now - this.lastT)
            const alpha = 1 - Math.exp(-dt / tau)
            this.sx += alpha * (target.x - this.sx)
            this.sy += alpha * (target.y - this.sy)
        }
        this.lastT = now
        this.sx = snap(this.sx)
        this.sy = snap(this.sy)
        return { x: this.sx, y: this.sy }
    }

    reset() {
        this.buffer = []
        this.sx = 0
        this.sy = 0
        this.lastT = null
    }
}

// ---------------------------------------------------------------------------------------------------------------
// Mouse steering: X sets a persistent position, like a wheel -> left stick X

export class MouseSteering {
    private pending: { t: number; dx: number }[] = []
    private position = 0
    private lastT: number | null = null

    record(t: number, dx: number) {
        if (!Number.isFinite(t) || !Number.isFinite(dx)) {
            return
        }
        this.pending.push({ t, dx })
        if (this.pending.length > MOUSE_BUFFER_MAX) {
            // Never lose travel: fold the oldest into its neighbour
            const [first, second] = this.pending.splice(0, 2)
            this.pending.unshift({ t: second.t, dx: first.dx + second.dx })
        }
    }

    center() {
        this.pending = []
        this.position = 0
    }

    private decay(dt: number, returnMs: number) {
        if (returnMs > 0 && dt > 0) {
            this.position *= Math.exp(-dt / returnMs)
        }
    }

    /** Raw position in [-1, 1] before the curve. */
    get rawPosition() {
        return this.position
    }

    sample(now: number, shape: MouseShape): number {
        const perPx = sensitivityScale(shape.sensitivity) / STEER_FULL_LOCK_PX
        const returnMs = clampSteerReturnMs(shape.steerReturnMs)
        let t = this.lastT ?? now
        let index = 0
        for (; index < this.pending.length && this.pending[index].t <= now; index++) {
            const event = this.pending[index]
            const at = Math.max(t, event.t)
            this.decay(at - t, returnMs)
            t = at
            this.position = clampAxis(this.position + event.dx * perPx)
        }
        this.pending.splice(0, index)
        this.decay(now - t, returnMs)
        this.lastT = now
        this.position = snap(this.position)
        const m = Math.abs(this.position)
        return Math.sign(this.position) * shapeMagnitude(m, shape.curve, shape.push)
    }

    reset() {
        this.pending = []
        this.position = 0
        this.lastT = null
    }
}

// ---------------------------------------------------------------------------------------------------------------
// Ramps: exponential ease-out toward 1 (95 % at the ramp time), twice as fast on release

interface RampState {
    on: boolean
    t0: number
    level0: number
}

export function rampLevel(state: RampState, now: number, rampMs: number): number {
    if (rampMs <= 0) {
        return state.on ? 1 : 0
    }
    const tau = rampMs / 3
    const dt = Math.max(0, now - state.t0)
    if (state.on) {
        return 1 - (1 - state.level0) * Math.exp(-dt / tau)
    }
    return snap(state.level0 * Math.exp(-dt / (tau / 2)))
}

// ---------------------------------------------------------------------------------------------------------------
// Keys

interface KeyRecord {
    downAt: number
    upAt: number | null
    /** Read by at least one earlier sample. */
    seen: boolean
    /** The delayed part of a combo was read by at least one earlier sample. */
    secondSeen: boolean
    lastSeenAt: number
}

export function isComboBinding(controls: readonly PadControl[]): boolean {
    const first = controls.some((c) => COMBO_FIRST.has(c))
    const rest = controls.some((c) => !COMBO_FIRST.has(c) && c !== 'Precision' && c !== 'SteerCenter')
    return first && rest
}

export function mouseButtonCode(button: number): string {
    return 'Mouse' + Math.max(0, Math.min(4, Math.trunc(button)))
}

export function wheelCode(deltaY: number): string {
    return deltaY < 0 ? 'WheelUp' : 'WheelDown'
}

export interface PadSampleInfo {
    precision: boolean
}

export class VirtualPad {
    config: VirtualPadConfig
    private keys = new Map<string, KeyRecord>()
    private ramps = new Map<PadControl, RampState>()
    private camera = new MouseCamera()
    private steering = new MouseSteering()
    lastInfo: PadSampleInfo = { precision: false }

    constructor(config?: Partial<VirtualPadConfig>) {
        this.config = {
            bindings: sanitizeBindings(config?.bindings),
            mouseMode: normalizeMouseMode(config?.mouseMode),
            mouse: sanitizeMouseShape(config?.mouse),
            feel: sanitizeFeel(config?.feel),
        }
    }

    /** New configuration (preset change): everything is released first. */
    setConfig(config: Partial<VirtualPadConfig>, now: number) {
        this.releaseAll(now)
        this.config = {
            bindings: sanitizeBindings(config.bindings ?? this.config.bindings),
            mouseMode: normalizeMouseMode(config.mouseMode ?? this.config.mouseMode),
            mouse: sanitizeMouseShape(config.mouse ?? this.config.mouse),
            feel: sanitizeFeel(config.feel ?? this.config.feel),
        }
    }

    /** Mouse settings only (sensitivity slider): keys stay pressed. */
    setMouseShape(shape: Partial<MouseShape>) {
        this.config.mouse = sanitizeMouseShape({ ...this.config.mouse, ...shape })
    }

    isBound(code: string): boolean {
        return this.config.bindings[code] !== undefined
    }

    keyDown(code: string, t: number) {
        const existing = this.keys.get(code)
        if (existing) {
            // Auto-repeat, or pressed again before the release took effect: one continuous press
            existing.upAt = null
            return
        }
        this.keys.set(code, { downAt: t, upAt: null, seen: false, secondSeen: false, lastSeenAt: t })
        if (this.config.bindings[code]?.includes('SteerCenter')) {
            this.steering.center()
        }
    }

    keyUp(code: string, t: number) {
        const record = this.keys.get(code)
        if (!record || record.upAt !== null) {
            return
        }
        record.upAt = Math.max(t, record.downAt)
    }

    /** Press and release, e.g. a wheel notch. */
    tap(code: string, t: number, durationMs: number) {
        this.keyDown(code, t)
        this.keyUp(code, t + Math.max(0, durationMs))
    }

    mouseButton(button: number, down: boolean, t: number) {
        const code = mouseButtonCode(button)
        if (down) {
            this.keyDown(code, t)
        } else {
            this.keyUp(code, t)
        }
    }

    wheel(deltaY: number, t: number) {
        if (deltaY === 0 || !Number.isFinite(deltaY)) {
            return
        }
        this.tap(wheelCode(deltaY), t, WHEEL_PULSE_MS)
    }

    mouseMove(dx: number, dy: number, t: number) {
        if (this.config.mouseMode === 'camera') {
            this.camera.record(t, dx, dy)
        } else if (this.config.mouseMode === 'steering') {
            this.steering.record(t, dx)
        }
    }

    centerSteering() {
        this.steering.center()
    }

    /** Window blur, pointer-lock loss, preset change, menu: nothing stays pressed. */
    releaseAll(_now?: number) {
        this.keys.clear()
        this.ramps.clear()
        this.camera.reset()
        this.steering.reset()
        this.lastInfo = { precision: false }
    }

    /** True while any key is held (or a release is still held back). */
    hasActiveKeys(): boolean {
        return this.keys.size > 0
    }

    private rampMsFor(control: PadControl): number {
        if (STICK_SET.has(control)) {
            return this.config.feel.stickRampMs
        }
        if (TRIGGER_SET.has(control)) {
            return this.config.feel.triggerRampMs
        }
        return 0
    }

    sample(now: number): PadState {
        const { bindings, feel } = this.config
        const delay = feel.comboDelayMs
        const active = new Map<PadControl, number>()
        const released = new Map<PadControl, number>()

        const activate = (control: PadControl, at: number) => {
            const previous = active.get(control)
            if (previous === undefined || at < previous) {
                active.set(control, at)
            }
        }

        for (const [code, record] of Array.from(this.keys.entries())) {
            const controls = bindings[code] ?? []
            const combo = delay > 0 && isComboBinding(controls)
            const secondAt = combo ? record.downAt + delay : record.downAt
            const secondOn = now >= secondAt

            if (record.upAt !== null) {
                const releaseAt = Math.max(record.upAt, record.downAt + MIN_PRESS_MS, secondAt)
                if (now >= releaseAt && record.seen && (!combo || record.secondSeen)) {
                    const at = Math.min(now, Math.max(releaseAt, record.lastSeenAt))
                    for (const control of controls) {
                        released.set(control, Math.max(released.get(control) ?? -Infinity, at))
                    }
                    this.keys.delete(code)
                    continue
                }
            }

            for (const control of controls) {
                if (!combo || COMBO_FIRST.has(control)) {
                    activate(control, record.downAt)
                } else if (secondOn) {
                    activate(control, secondAt)
                }
            }

            record.seen = true
            record.lastSeenAt = now
            if (secondOn) {
                record.secondSeen = true
            }
        }

        const level = (control: PadControl): number => {
            const on = active.has(control)
            let state = this.ramps.get(control)
            if (state === undefined) {
                if (!on) {
                    return 0
                }
                state = { on: false, t0: -Infinity, level0: 0 }
            }
            const rampMs = this.rampMsFor(control)
            if (state.on !== on) {
                const eventAt = on ? (active.get(control) as number) : (released.get(control) ?? now)
                const at = Math.min(now, Math.max(state.t0, eventAt))
                state = { on, t0: at, level0: rampLevel(state, at, rampMs) }
                this.ramps.set(control, state)
            }
            const value = rampLevel(state, now, rampMs)
            if (!on && value === 0) {
                this.ramps.delete(control)
            }
            return value
        }

        const out = neutralPadState()
        for (const button of PAD_BUTTONS) {
            out[button] = active.has(button) ? 1 : 0
            if (!active.has(button)) {
                this.ramps.delete(button)
            }
        }

        let lx = level('LeftStickRight') - level('LeftStickLeft')
        let ly = level('LeftStickDown') - level('LeftStickUp')
        let rx = level('RightStickRight') - level('RightStickLeft')
        let ry = level('RightStickDown') - level('RightStickUp')
        let lt = level('LeftTrigger')
        let rt = level('RightTrigger')
        ;[lx, ly] = radialClamp(lx, ly)
        ;[rx, ry] = radialClamp(rx, ry)

        if (this.config.mouseMode === 'camera') {
            const aim = this.camera.sample(now, this.config.mouse)
            rx = clampAxis(rx + aim.x)
            ry = clampAxis(ry + aim.y)
        } else if (this.config.mouseMode === 'steering') {
            lx = clampAxis(lx + this.steering.sample(now, this.config.mouse))
        }

        const precision = active.has('Precision')
        if (precision) {
            const scale = feel.precisionPercent / 100
            lx *= scale
            ly *= scale
            rx *= scale
            ry *= scale
            lt *= scale
            rt *= scale
        }
        this.lastInfo = { precision }

        out.LeftThumbXAxis = snap(lx)
        out.LeftThumbYAxis = snap(ly)
        out.RightThumbXAxis = snap(rx)
        out.RightThumbYAxis = snap(ry)
        out.LeftTrigger = snap(lt)
        out.RightTrigger = snap(rt)
        return out
    }
}

function radialClamp(x: number, y: number): [number, number] {
    const m = Math.hypot(x, y)
    if (m > 1) {
        return [x / m, y / m]
    }
    return [x, y]
}

// ---------------------------------------------------------------------------------------------------------------
// One controller: a physical controller and the virtual one are merged into controller 0

/** Buttons and triggers: the larger value. Sticks: sum, then clamp to [-1, 1] (like gyro right-stick mode). */
export function mergePadStates(physical: Partial<PadState> | undefined | null, virtual: PadState): PadState {
    const out = { ...virtual }
    if (!physical) {
        return out
    }
    for (const button of PAD_BUTTONS) {
        out[button] = Math.max(Number(physical[button]) || 0, virtual[button])
    }
    for (const trigger of PAD_TRIGGERS) {
        out[trigger] = Math.max(Number(physical[trigger]) || 0, virtual[trigger])
    }
    for (const axis of ['LeftThumbXAxis', 'LeftThumbYAxis', 'RightThumbXAxis', 'RightThumbYAxis'] as const) {
        out[axis] = clampAxis((Number(physical[axis]) || 0) + virtual[axis])
    }
    if (typeof physical.GamepadIndex === 'number') {
        out.GamepadIndex = physical.GamepadIndex
    }
    return out
}

export function isButtonControl(control: PadControl): control is PadButton {
    return BUTTON_SET.has(control)
}
