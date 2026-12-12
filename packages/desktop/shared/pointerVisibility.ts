export const POINTER_IDLE_MS = 2000

export interface PointerState {
    idleMs: number
    /** Mouse & Keyboard mode: the pointer is either locked in the game or free on purpose. */
    mouseKeyboard: boolean
    /** Toolbar, system menu, debug panel or a question on screen. */
    uiOpen: boolean
}

/** Playing with a controller, a still pointer is only in the way of the picture. */
export function shouldHidePointer({ idleMs, mouseKeyboard, uiOpen }: PointerState): boolean {
    return !mouseKeyboard && !uiOpen && idleMs >= POINTER_IDLE_MS
}
