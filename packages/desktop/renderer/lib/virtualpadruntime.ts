import KeyboardDriver from 'xbox-xcloud-player/dist/Driver/Keyboard'
import InputChannel from 'xbox-xcloud-player/dist/Channel/Input'
import { neutralPadState, PadState, VirtualPad, VirtualPadConfig } from '../../shared/virtualPad'

// Keyboard to Gamepad, with the mouse on a stick.
//
// In this mode the player reads, every 16 ms, the state of controller 0 from the gamepad driver and the state of its
// keyboard driver, and merges them into the one controller it sends. The keyboard and the mouse are fed into that
// keyboard state, so there is always exactly one controller: with no physical controller the virtual one is controller
// 0, with one the two are merged (a physical stick and the mouse add up). Local co-op controllers 1-3 are untouched.
//
// Nothing here runs on a timer: events are recorded with their time and the state is computed when the player reads it.

const AXES = ['LeftThumbXAxis', 'LeftThumbYAxis', 'RightThumbXAxis', 'RightThumbYAxis'] as const

let installed = false
let active: VirtualPadSession | null = null

function clampAxis(value: number): number {
    return value > 1 ? 1 : value < -1 ? -1 : value
}

function eventTime(e: Event): number {
    const now = performance.now()
    const t = e.timeStamp
    return Number.isFinite(t) && t > 0 && t <= now ? t : now
}

function isTextTarget(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null
    if (!el || typeof el.tagName !== 'string') {
        return false
    }
    const tag = el.tagName.toLowerCase()
    return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable === true
}

/** Hotkeys of the stream page itself: they never reach the controller. */
export function isKbmHotkey(e: KeyboardEvent): 'overlay' | 'cycle' | undefined {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'KeyK') {
        return 'overlay'
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'Period') {
        return 'cycle'
    }
    return undefined
}

export function applyVirtualPad() {
    if (installed) {
        return
    }
    installed = true

    const driverProto = KeyboardDriver.prototype as any
    const originalKeyChange = driverProto.onKeyChange
    const originalRequestState = driverProto.requestState
    driverProto.onKeyChange = function (e: KeyboardEvent, down: boolean) {
        const session = active
        if (session && session.ownsDriver(this)) {
            session.onKey(e, down)
            return
        }
        return originalKeyChange.call(this, e, down)
    }
    driverProto.requestState = function () {
        const base = originalRequestState.call(this)
        const session = active
        if (session && session.ownsDriver(this)) {
            return session.requestState(base)
        }
        return base
    }

    // The player keeps the larger of the two values of an axis; with the mouse on a stick they add up instead, so a
    // physical stick and the mouse can be used together.
    const channelProto = InputChannel.prototype as any
    const originalMerge = channelProto.mergeState
    channelProto.mergeState = function (gpState: any, kbState: any, adHoc: any) {
        const merged = originalMerge.call(this, gpState, kbState, adHoc)
        const session = active
        if (session && session.ownsChannel(this)) {
            for (const axis of AXES) {
                merged[axis] = clampAxis(Number(gpState?.[axis] ?? 0) + Number(kbState?.[axis] ?? 0))
            }
        }
        return merged
    }
}

export interface VirtualPadSessionOptions {
    /** The element a click on which takes the mouse (the stream). */
    holder: () => HTMLElement | null
    onLockChange?: (locked: boolean) => void
}

export class VirtualPadSession {
    readonly pad = new VirtualPad()
    private player: any
    private options: VirtualPadSessionOptions
    private config: VirtualPadConfig | undefined
    private suspended = false
    private started = false
    private locked = false
    private lockedByUs = false

    constructor(player: any, options: VirtualPadSessionOptions) {
        this.player = player
        this.options = options
    }

    ownsDriver(driver: unknown): boolean {
        return this.started && this.player?._keyboardDriver === driver
    }

    ownsChannel(channel: any): boolean {
        return this.started && (channel?._client === this.player || channel?.getClient?.() === this.player)
    }

    get mouseWanted(): boolean {
        return this.config !== undefined && this.config.mouseMode !== 'off'
    }

    get isLocked(): boolean {
        return this.locked
    }

    start() {
        if (this.started) {
            return
        }
        applyVirtualPad()
        if (active && active !== this) {
            active.stop()
        }
        active = this
        this.started = true
        document.addEventListener('mousedown', this.onMouseDown, true)
        document.addEventListener('mouseup', this.onMouseUp, true)
        document.addEventListener('mousemove', this.onMouseMove, true)
        document.addEventListener('wheel', this.onWheel, { capture: true, passive: false })
        document.addEventListener('contextmenu', this.onContextMenu, true)
        document.addEventListener('pointerlockchange', this.onLockChange)
        document.addEventListener('visibilitychange', this.onVisibility)
        window.addEventListener('blur', this.onBlur)
    }

    stop() {
        if (!this.started) {
            return
        }
        this.releaseMouse()
        this.pad.releaseAll(performance.now())
        document.removeEventListener('mousedown', this.onMouseDown, true)
        document.removeEventListener('mouseup', this.onMouseUp, true)
        document.removeEventListener('mousemove', this.onMouseMove, true)
        document.removeEventListener('wheel', this.onWheel, true)
        document.removeEventListener('contextmenu', this.onContextMenu, true)
        document.removeEventListener('pointerlockchange', this.onLockChange)
        document.removeEventListener('visibilitychange', this.onVisibility)
        window.removeEventListener('blur', this.onBlur)
        this.started = false
        if (active === this) {
            active = null
        }
    }

    /** A new preset or mouse setting: everything held is released first. */
    setConfig(config: VirtualPadConfig) {
        this.config = config
        this.pad.setConfig(config, performance.now())
        if (config.mouseMode === 'off') {
            this.releaseMouse()
        }
    }

    /** The stream menu or the overlay is open: nothing is sent and the mouse is given back. */
    setSuspended(suspended: boolean) {
        if (this.suspended === suspended) {
            return
        }
        this.suspended = suspended
        this.pad.releaseAll(performance.now())
        if (suspended) {
            this.releaseMouse()
        }
    }

    releaseAll() {
        this.pad.releaseAll(performance.now())
    }

    centerSteering() {
        this.pad.centerSteering()
    }

    releaseMouse() {
        if (this.lockedByUs && typeof document !== 'undefined' && document.pointerLockElement && typeof document.exitPointerLock === 'function') {
            document.exitPointerLock()
        }
    }

    onKey(e: KeyboardEvent, down: boolean) {
        if (down && (this.suspended || isTextTarget(e.target) || isKbmHotkey(e))) {
            return
        }
        if (!down) {
            this.pad.keyUp(e.code, eventTime(e))
            return
        }
        if (e.repeat) {
            return
        }
        this.pad.keyDown(e.code, eventTime(e))
    }

    requestState(base: Partial<PadState>): PadState {
        const virtual = this.suspended ? neutralPadState() : this.pad.sample(performance.now())
        // Buttons pressed by the app itself (the Home button of the bar) still go through the keyboard state
        const state: PadState = { ...virtual }
        for (const key of Object.keys(virtual) as (keyof PadState)[]) {
            if (key === 'GamepadIndex' || (AXES as readonly string[]).includes(key)) {
                continue
            }
            const pressed = Number(base?.[key] ?? 0)
            if (pressed > (state[key] as number)) {
                (state as any)[key] = pressed
            }
        }
        state.GamepadIndex = 0
        return state
    }

    private requestLock(target: HTMLElement) {
        const request = (options?: any): Promise<void> | void => (target.requestPointerLock as any)(options)
        try {
            // Raw movement, without the acceleration of the system, where it is supported
            const result = request({ unadjustedMovement: true })
            if (result && typeof (result as Promise<void>).catch === 'function') {
                (result as Promise<void>).catch((error: any) => {
                    if (error?.name === 'NotSupportedError') {
                        try {
                            const fallback = request()
                            if (fallback && typeof (fallback as Promise<void>).catch === 'function') {
                                (fallback as Promise<void>).catch(() => {})
                            }
                        } catch {
                            // Lock refused: the mouse stays free
                        }
                    }
                })
            }
        } catch {
            try {
                request()
            } catch {
                // Lock refused: the mouse stays free
            }
        }
    }

    private onMouseDown = (e: MouseEvent) => {
        if (this.suspended || !this.mouseWanted) {
            return
        }
        if (this.locked) {
            e.preventDefault()
            this.pad.mouseButton(e.button, true, eventTime(e))
            return
        }
        const holder = this.options.holder()
        if (e.button === 0 && holder && e.target instanceof Node && holder.contains(e.target)) {
            // This click only takes the mouse: it is not a press
            this.lockedByUs = true
            this.requestLock(holder)
        }
    }

    private onMouseUp = (e: MouseEvent) => {
        if (this.locked) {
            e.preventDefault()
        }
        this.pad.mouseButton(e.button, false, eventTime(e))
    }

    private onMouseMove = (e: MouseEvent) => {
        if (!this.locked || this.suspended) {
            return
        }
        const dx = Number(e.movementX) || 0
        const dy = Number(e.movementY) || 0
        if (dx !== 0 || dy !== 0) {
            this.pad.mouseMove(dx, dy, eventTime(e))
        }
    }

    private onWheel = (e: WheelEvent) => {
        if (!this.locked || this.suspended || e.deltaY === 0) {
            return
        }
        e.preventDefault()
        this.pad.wheel(e.deltaY, eventTime(e))
    }

    private onContextMenu = (e: MouseEvent) => {
        if (this.locked) {
            e.preventDefault()
        }
    }

    private onLockChange = () => {
        const holder = this.options.holder()
        const locked = Boolean(holder && document.pointerLockElement && holder.contains(document.pointerLockElement))
        if (locked === this.locked) {
            return
        }
        this.locked = locked
        if (!locked) {
            // Esc, the stream menu, another window: nothing stays held
            this.lockedByUs = false
            this.pad.releaseAll(performance.now())
        }
        this.options.onLockChange?.(locked)
    }

    private onVisibility = () => {
        if (document.visibilityState === 'hidden') {
            this.pad.releaseAll(performance.now())
        }
    }

    private onBlur = () => {
        this.pad.releaseAll(performance.now())
    }
}

export function activeVirtualPadSession(): VirtualPadSession | null {
    return active
}
