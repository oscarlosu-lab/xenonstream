// Pure layout, navigation and text-editing logic for the in-app on-screen keyboard (OSK).
// No DOM access here so it can be unit tested in a plain node environment.

export type OskMode = 'auto' | 'steam' | 'off'
export const OSK_MODES: readonly OskMode[] = ['auto', 'steam', 'off']
export const DEFAULT_OSK_MODE: OskMode = 'auto'

export function normalizeOskMode(value: unknown): OskMode {
    return typeof value === 'string' && (OSK_MODES as readonly string[]).indexOf(value) !== -1
        ? value as OskMode
        : DEFAULT_OSK_MODE
}

/** Event a page (or the gamepad navigation hook) dispatches on `window` to ask for a keyboard for an input. */
export const OSK_OPEN_EVENT = 'xenonstream:open-osk'
export interface OskOpenEventDetail {
    input: HTMLInputElement
}

/** Input types that may get the on-screen keyboard. Password fields are deliberately excluded. */
export function isOskInputType(type: string | null | undefined): boolean {
    const normalized = (type || 'text').toLowerCase()
    return normalized === 'text' || normalized === 'search'
}

export type OskPage = 'letters' | 'symbols' | 'accents'
export type OskAction = 'backspace' | 'shift' | 'space' | 'cursor_left' | 'cursor_right' | 'done' | 'page'

export interface OskCharKey {
    kind: 'char'
    value: string
    span: number
}
export interface OskActionKey {
    kind: 'action'
    action: OskAction
    span: number
    /** Target page for `page` keys. */
    page?: OskPage
}
export type OskKey = OskCharKey | OskActionKey
export type OskRow = OskKey[]

/** Every row spans this many columns; keys may span several. */
export const OSK_COLUMNS = 11

function chars(list: string): OskKey[] {
    return Array.from(list).map((value) => ({ kind: 'char', value, span: 1 }))
}
function action(name: OskAction, span = 1, page?: OskPage): OskActionKey {
    return page ? { kind: 'action', action: name, span, page } : { kind: 'action', action: name, span }
}

function bottomRow(first: OskPage, second: OskPage): OskRow {
    return [
        action('page', 2, first),
        action('page', 2, second),
        action('space', 4),
        action('cursor_left'),
        action('cursor_right'),
        action('done'),
    ]
}

const LAYOUTS: Record<OskPage, OskRow[]> = {
    letters: [
        [...chars('1234567890'), action('backspace')],
        chars('qwertyuiop@'),
        chars('asdfghjkl\'-'),
        [action('shift'), ...chars('zxcvbnm,./')],
        bottomRow('symbols', 'accents'),
    ],
    symbols: [
        [...chars('1234567890'), action('backspace')],
        chars('!@#$%^&*()?'),
        chars('-_=+[]{};:"'),
        chars('\'`~\\|<>¿¡/€'),
        bottomRow('letters', 'accents'),
    ],
    accents: [
        [...chars('1234567890'), action('backspace')],
        chars('áéíóúýàèìòù'),
        chars('âêîôûäëïöüÿ'),
        [action('shift'), ...chars('ñçãõåæøœßł')],
        bottomRow('symbols', 'letters'),
    ],
}

export function getOskLayout(page: OskPage): OskRow[] {
    return LAYOUTS[page]
}

/** Position of the highlighted key: row index and key index inside that row. */
export interface OskFocus {
    row: number
    key: number
}

/** Column where a key starts (sum of the spans before it). */
export function keyStartColumn(row: OskRow, keyIndex: number): number {
    let col = 0
    for (let i = 0; i < keyIndex && i < row.length; i++) {
        col += row[i].span
    }
    return col
}

function keyCenter(row: OskRow, keyIndex: number): number {
    return keyStartColumn(row, keyIndex) + row[keyIndex].span / 2
}

/** Key of `row` whose span covers column `center` (or the nearest one). */
export function keyAtColumn(row: OskRow, center: number): number {
    let best = 0
    let bestDistance = Infinity
    for (let i = 0; i < row.length; i++) {
        const start = keyStartColumn(row, i)
        if (center >= start && center < start + row[i].span) {
            return i
        }
        const distance = Math.abs(keyCenter(row, i) - center)
        if (distance < bestDistance) {
            bestDistance = distance
            best = i
        }
    }
    return best
}

export function clampFocus(layout: OskRow[], focus: OskFocus): OskFocus {
    const row = Math.max(0, Math.min(layout.length - 1, focus.row))
    const key = Math.max(0, Math.min(layout[row].length - 1, focus.key))
    return { row, key }
}

export type OskDirection = 'up' | 'down' | 'left' | 'right'

/** D-pad movement over the grid. Wraps around both horizontally and vertically. */
export function moveOskFocus(layout: OskRow[], focus: OskFocus, direction: OskDirection): OskFocus {
    const current = clampFocus(layout, focus)
    const row = layout[current.row]
    if (direction === 'left' || direction === 'right') {
        const step = direction === 'left' ? -1 : 1
        return { row: current.row, key: (current.key + step + row.length) % row.length }
    }
    const step = direction === 'up' ? -1 : 1
    const nextRow = (current.row + step + layout.length) % layout.length
    return { row: nextRow, key: keyAtColumn(layout[nextRow], keyCenter(row, current.key)) }
}

/** Keeps the highlight in the same place (row + column) when the page changes. */
export function mapFocusToLayout(from: OskRow[], focus: OskFocus, to: OskRow[]): OskFocus {
    const current = clampFocus(from, focus)
    const row = Math.min(current.row, to.length - 1)
    return { row, key: keyAtColumn(to[row], keyCenter(from[current.row], current.key)) }
}

/** Character a char key types with the current case. Keeps the key as is when no single-char upper form exists (ß). */
export function keyCharacter(key: OskCharKey, upper: boolean): string {
    if (!upper) {
        return key.value
    }
    const up = key.value.toUpperCase()
    return Array.from(up).length === 1 ? up : key.value
}

// ---- Text editing on (text, cursor) ------------------------------------------------------------

export interface OskText {
    text: string
    cursor: number
}

export function clampCursor(state: OskText): OskText {
    const cursor = Math.max(0, Math.min(state.text.length, Math.floor(Number.isFinite(state.cursor) ? state.cursor : state.text.length)))
    return { text: state.text, cursor }
}

/** Inserts at the cursor. `maxLength` < 0 (or undefined) means unlimited, like HTMLInputElement.maxLength. */
export function insertText(state: OskText, value: string, maxLength?: number): OskText {
    const current = clampCursor(state)
    let insert = value
    if (typeof maxLength === 'number' && maxLength >= 0) {
        const room = maxLength - current.text.length
        if (room <= 0) {
            return current
        }
        insert = insert.slice(0, room)
    }
    return {
        text: current.text.slice(0, current.cursor) + insert + current.text.slice(current.cursor),
        cursor: current.cursor + insert.length,
    }
}

function isLowSurrogate(code: number): boolean {
    return code >= 0xdc00 && code <= 0xdfff
}
function isHighSurrogate(code: number): boolean {
    return code >= 0xd800 && code <= 0xdbff
}

/** Deletes the character before the cursor (a whole surrogate pair when needed). */
export function deleteBackward(state: OskText): OskText {
    const current = clampCursor(state)
    if (current.cursor === 0) {
        return current
    }
    let start = current.cursor - 1
    if (start > 0 && isLowSurrogate(current.text.charCodeAt(start)) && isHighSurrogate(current.text.charCodeAt(start - 1))) {
        start--
    }
    return { text: current.text.slice(0, start) + current.text.slice(current.cursor), cursor: start }
}

/** Moves the cursor by `delta` characters, clamped to the text bounds, stepping over surrogate pairs. */
export function moveCursor(state: OskText, delta: number): OskText {
    let { text, cursor } = clampCursor(state)
    const step = delta < 0 ? -1 : 1
    for (let i = 0; i < Math.abs(delta); i++) {
        const next = cursor + step
        if (next < 0 || next > text.length) {
            break
        }
        cursor = next
        if (cursor > 0 && cursor < text.length && isLowSurrogate(text.charCodeAt(cursor)) && isHighSurrogate(text.charCodeAt(cursor - 1))) {
            cursor += step
        }
    }
    return { text, cursor }
}

// ---- Full keyboard state -----------------------------------------------------------------------

export interface OskState extends OskText {
    page: OskPage
    upper: boolean
    focus: OskFocus
}

export function createOskState(text = '', cursor?: number): OskState {
    return {
        ...clampCursor({ text, cursor: cursor ?? text.length }),
        page: 'letters',
        upper: false,
        focus: { row: 1, key: 0 },
    }
}

export function setOskPage(state: OskState, page: OskPage): OskState {
    if (page === state.page) {
        return state
    }
    return { ...state, page, focus: mapFocusToLayout(getOskLayout(state.page), state.focus, getOskLayout(page)) }
}

export function toggleOskCase(state: OskState): OskState {
    return { ...state, upper: !state.upper }
}

export function focusedKey(state: OskState): OskKey {
    const layout = getOskLayout(state.page)
    const focus = clampFocus(layout, state.focus)
    return layout[focus.row][focus.key]
}

export interface OskPressResult {
    state: OskState
    /** True when the key asks to confirm and close the keyboard. */
    done: boolean
}

/** Applies a key press (from the pad, mouse or touch). */
export function pressOskKey(state: OskState, key: OskKey, maxLength?: number): OskPressResult {
    if (key.kind === 'char') {
        const edited = insertText(state, keyCharacter(key, state.upper), maxLength)
        return { state: { ...state, text: edited.text, cursor: edited.cursor }, done: false }
    }
    switch (key.action) {
    case 'backspace': {
        const edited = deleteBackward(state)
        return { state: { ...state, text: edited.text, cursor: edited.cursor }, done: false }
    }
    case 'space': {
        const edited = insertText(state, ' ', maxLength)
        return { state: { ...state, text: edited.text, cursor: edited.cursor }, done: false }
    }
    case 'shift':
        return { state: toggleOskCase(state), done: false }
    case 'cursor_left':
    case 'cursor_right': {
        const edited = moveCursor(state, key.action === 'cursor_left' ? -1 : 1)
        return { state: { ...state, cursor: edited.cursor }, done: false }
    }
    case 'page':
        return { state: key.page ? setOskPage(state, key.page) : state, done: false }
    case 'done':
        return { state, done: true }
    default:
        return { state, done: false }
    }
}

// ---- Button hold repeat ------------------------------------------------------------------------

/**
 * Edge + hold-to-repeat detector for one button: fires on press, then after `initialDelayMs`,
 * then every `repeatMs`. A button already held when tracking starts never fires until released.
 */
export class OskRepeater {
    private held = false
    private next = 0
    private armed: boolean

    constructor(
        private readonly initialDelayMs: number,
        private readonly repeatMs: number,
        initiallyHeld = false,
    ) {
        this.armed = !initiallyHeld
        this.held = initiallyHeld
    }

    update(pressed: boolean, now: number): boolean {
        if (!pressed) {
            this.held = false
            this.armed = true
            return false
        }
        if (!this.armed) {
            return false
        }
        if (!this.held) {
            this.held = true
            this.next = now + this.initialDelayMs
            return true
        }
        if (this.repeatMs > 0 && now >= this.next) {
            this.next = now + this.repeatMs
            return true
        }
        return false
    }
}

/** Backspace (X) repeat timings. */
export const OSK_DELETE_REPEAT_DELAY_MS = 350
export const OSK_DELETE_REPEAT_MS = 80
/** D-pad / stick / trigger repeat timings, matching the app-wide navigation feel. */
export const OSK_NAV_REPEAT_DELAY_MS = 340
export const OSK_NAV_REPEAT_MS = 115
