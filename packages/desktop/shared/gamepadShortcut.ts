export type GamepadMenuShortcutPreset = 'lb_rb_menu' | 'view_menu' | 'lb_rb_view' | 'ls_rs' | 'disabled'

export const DEFAULT_MENU_SHORTCUT_PRESET: GamepadMenuShortcutPreset = 'lb_rb_menu'
export const MENU_SHORTCUT_HOLD_MIN_MS = 200
export const MENU_SHORTCUT_HOLD_MAX_MS = 1200
export const MENU_SHORTCUT_HOLD_DEFAULT_MS = 400

export const GAMEPAD_MENU_COMBO_BUTTONS: Record<GamepadMenuShortcutPreset, readonly number[]> = {
    lb_rb_menu: [4, 5, 9],
    view_menu: [8, 9],
    lb_rb_view: [4, 5, 8],
    ls_rs: [10, 11],
    disabled: [],
}

const VALID_PRESETS = new Set<string>(['lb_rb_menu', 'view_menu', 'lb_rb_view', 'ls_rs', 'disabled'])

export function normalizeMenuShortcutPreset(value: unknown): GamepadMenuShortcutPreset {
    if (typeof value === 'string' && VALID_PRESETS.has(value)) {
        return value as GamepadMenuShortcutPreset
    }
    return DEFAULT_MENU_SHORTCUT_PRESET
}

export function clampMenuShortcutHoldMs(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return MENU_SHORTCUT_HOLD_DEFAULT_MS
    }
    return Math.max(MENU_SHORTCUT_HOLD_MIN_MS, Math.min(MENU_SHORTCUT_HOLD_MAX_MS, Math.round(value)))
}

export interface GamepadButtonLike {
    pressed?: boolean
    value?: number
}

export interface GamepadLike {
    connected?: boolean
    mapping?: string
    buttons?: readonly (GamepadButtonLike | undefined)[]
}

export function isGamepadComboPressed(
    gamepad: GamepadLike | null | undefined,
    preset: GamepadMenuShortcutPreset,
): boolean {
    if (preset === 'disabled' || !gamepad || !gamepad.connected) {
        return false
    }
    const buttons = gamepad.buttons
    if (!buttons || (gamepad.mapping !== 'standard' && buttons.length < 12)) {
        return false
    }
    const indices = GAMEPAD_MENU_COMBO_BUTTONS[preset]
    if (indices.length === 0) {
        return false
    }
    for (let i = 0; i < indices.length; i++) {
        const btn = buttons[indices[i]]
        if (!btn || (!btn.pressed && (btn.value ?? 0) < 0.5)) {
            return false
        }
    }
    return true
}

export interface GamepadHoldResult {
    triggered: boolean
    holding: boolean
    progress: number
}

export class GamepadComboHoldDetector {
    private holdStartMs: number | null = null
    private firedThisHold = false

    update(
        gamepads: readonly (GamepadLike | null | undefined)[],
        preset: GamepadMenuShortcutPreset,
        holdMs: number,
        nowMs: number,
    ): GamepadHoldResult {
        if (preset === 'disabled') {
            this.reset()
            return { triggered: false, holding: false, progress: 0 }
        }

        let comboPressed = false
        for (let i = 0; i < gamepads.length; i++) {
            if (isGamepadComboPressed(gamepads[i], preset)) {
                comboPressed = true
                break
            }
        }

        if (!comboPressed) {
            this.reset()
            return { triggered: false, holding: false, progress: 0 }
        }

        if (this.holdStartMs === null) {
            this.holdStartMs = nowMs
            this.firedThisHold = false
        }

        const effectiveHold = clampMenuShortcutHoldMs(holdMs)
        const elapsed = Math.max(0, nowMs - this.holdStartMs)
        const progress = Math.min(1, elapsed / effectiveHold)

        if (!this.firedThisHold && elapsed >= effectiveHold) {
            this.firedThisHold = true
            return { triggered: true, holding: true, progress: 1 }
        }

        return { triggered: false, holding: true, progress }
    }

    reset(): void {
        this.holdStartMs = null
        this.firedThisHold = false
    }
}
