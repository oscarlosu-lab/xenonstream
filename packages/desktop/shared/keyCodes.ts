// Physical key positions (KeyboardEvent.code) for the Keyboard to Gamepad bindings.
// Older versions stored the key map by KeyboardEvent.key (the produced character); it is migrated once.

import { Bindings, isPadControl, PadControl, sanitizeBindings } from './virtualPad'

const NAMED_KEYS: Record<string, string> = {
    ' ': 'Space',
    Spacebar: 'Space',
    Enter: 'Enter',
    Tab: 'Tab',
    Backspace: 'Backspace',
    Escape: 'Escape',
    Delete: 'Delete',
    Insert: 'Insert',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
    ArrowLeft: 'ArrowLeft',
    ArrowRight: 'ArrowRight',
    ArrowUp: 'ArrowUp',
    ArrowDown: 'ArrowDown',
    Shift: 'ShiftLeft',
    Control: 'ControlLeft',
    Alt: 'AltLeft',
    CapsLock: 'CapsLock',
    ContextMenu: 'ContextMenu',
    '[': 'BracketLeft',
    '{': 'BracketLeft',
    ']': 'BracketRight',
    '}': 'BracketRight',
    '-': 'Minus',
    _: 'Minus',
    '=': 'Equal',
    '+': 'Equal',
    ';': 'Semicolon',
    ':': 'Semicolon',
    "'": 'Quote',
    '"': 'Quote',
    ',': 'Comma',
    '<': 'Comma',
    '.': 'Period',
    '>': 'Period',
    '/': 'Slash',
    '?': 'Slash',
    '\\': 'Backslash',
    '|': 'Backslash',
    '`': 'Backquote',
    '~': 'Backquote',
}

const SHIFTED_DIGITS = ')!@#$%^&*('

/** Code for a KeyboardEvent.key value of the old key map (US layout), or undefined if unknown. */
export function legacyKeyToCode(key: string): string | undefined {
    if (typeof key !== 'string' || key === '') {
        return undefined
    }
    if (NAMED_KEYS[key] !== undefined) {
        return NAMED_KEYS[key]
    }
    if (/^[a-zA-Z]$/.test(key)) {
        return 'Key' + key.toUpperCase()
    }
    if (/^[0-9]$/.test(key)) {
        return 'Digit' + key
    }
    const shifted = SHIFTED_DIGITS.indexOf(key)
    if (key.length === 1 && shifted >= 0) {
        return 'Digit' + shifted
    }
    if (/^F([1-9]|1[0-9]|2[0-4])$/.test(key)) {
        return key
    }
    return undefined
}

export interface LegacyMigration {
    bindings: Bindings
    /** Keys of the old map that have no known physical position (kept out). */
    unmapped: string[]
}

/** Convert the old `{ key: control }` map to `{ code: [controls] }`, keeping every binding it can place. */
export function migrateLegacyKeymap(raw: unknown): LegacyMigration {
    const bindings: Record<string, PadControl[]> = {}
    const unmapped: string[] = []
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return { bindings, unmapped }
    }
    for (const [key, control] of Object.entries(raw as Record<string, unknown>)) {
        if (!isPadControl(control)) {
            continue
        }
        const code = legacyKeyToCode(key)
        if (code === undefined) {
            unmapped.push(key)
            continue
        }
        const list = bindings[code] ?? []
        if (!list.includes(control)) {
            list.push(control)
        }
        bindings[code] = list
    }
    return { bindings: sanitizeBindings(bindings), unmapped }
}

/** True when two old-style maps bind the same keys to the same controls. */
export function sameLegacyKeymap(a: unknown, b: unknown): boolean {
    const norm = (value: unknown) => {
        if (!value || typeof value !== 'object') {
            return ''
        }
        return Object.entries(value as Record<string, unknown>)
            .map(([k, v]) => k + '=' + String(v))
            .sort()
            .join('|')
    }
    return norm(a) === norm(b)
}

const MOUSE_LABEL_KEYS: Record<string, string> = {
    Mouse0: 'mouseLeft',
    Mouse1: 'mouseMiddle',
    Mouse2: 'mouseRight',
    Mouse3: 'mouseBack',
    Mouse4: 'mouseForward',
    WheelUp: 'wheelUp',
    WheelDown: 'wheelDown',
}

/** i18n key (under settings.kbm.keys) for mouse codes, undefined for keyboard codes. */
export function mouseCodeLabelKey(code: string): string | undefined {
    return MOUSE_LABEL_KEYS[code]
}

/** Readable name of a code without layout information: KeyQ -> Q, Digit1 -> 1, ShiftLeft -> Shift L. */
export function fallbackCodeLabel(code: string): string {
    if (/^Key[A-Z]$/.test(code)) {
        return code.slice(3)
    }
    if (/^Digit[0-9]$/.test(code)) {
        return code.slice(5)
    }
    if (/^Numpad[0-9]$/.test(code)) {
        return 'Num ' + code.slice(6)
    }
    const sided = /^(Shift|Control|Alt|Meta)(Left|Right)$/.exec(code)
    if (sided) {
        const name = sided[1] === 'Control' ? 'Ctrl' : sided[1]
        return name + ' ' + (sided[2] === 'Left' ? 'L' : 'R')
    }
    const arrows: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' }
    if (arrows[code]) {
        return arrows[code]
    }
    return code
}

/**
 * Label for a code using the user's layout map (from navigator.keyboard.getLayoutMap()) when it knows the key,
 * so an AZERTY user sees "A" for KeyQ.
 */
export function codeLabel(code: string, layout?: { get(code: string): string | undefined } | null): string {
    const fromLayout = layout?.get(code)
    if (typeof fromLayout === 'string' && fromLayout.trim() !== '' && /^(Key|Digit|Bracket|Minus|Equal|Semicolon|Quote|Comma|Period|Slash|Backslash|Backquote|IntlBackslash)/.test(code)) {
        return fromLayout.length === 1 ? fromLayout.toUpperCase() : fromLayout
    }
    return fallbackCodeLabel(code)
}
