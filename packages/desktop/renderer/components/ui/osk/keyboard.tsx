import React from 'react'
import { useTranslation } from 'react-i18next'
import {
    createOskState,
    focusedKey,
    getOskLayout,
    moveOskFocus,
    OSK_DELETE_REPEAT_DELAY_MS,
    OSK_DELETE_REPEAT_MS,
    OSK_NAV_REPEAT_DELAY_MS,
    OSK_NAV_REPEAT_MS,
    OskDirection,
    OskKey,
    OskRepeater,
    OskState,
    pressOskKey,
    keyCharacter,
    deleteBackward,
    insertText,
    moveCursor,
    toggleOskCase,
} from '../../../../shared/oskLayout'

export interface OnScreenKeyboardProps {
    initialValue: string
    initialCursor?: number
    maxLength?: number
    /** Writing direction of the edited field; the key grid itself always stays LTR. */
    dir?: 'ltr' | 'rtl'
    placeholder?: string
    onSubmit: (value: string) => void
    onCancel: () => void
}

// Standard-mapping gamepad buttons used while the keyboard is open.
// B (1) and LB / RB (4 / 5) are handled by the app-wide navigation hook through
// `data-gamepad-cancel` and `data-gamepad-page-prev|next`, so they are not polled here.
const BTN_A = 0
const BTN_X = 2
const BTN_Y = 3
const BTN_LT = 6
const BTN_RT = 7
const BTN_MENU = 9
const BTN_LS = 10
const STICK_THRESHOLD = 0.6
const TRIGGER_THRESHOLD = 0.5

type PadControl = 'a' | 'x' | 'y' | 'lt' | 'rt' | 'menu' | 'ls' | OskDirection

function readPad(pads: (Gamepad | null)[]): Record<PadControl, boolean> {
    const state: Record<PadControl, boolean> = {
        a: false, x: false, y: false, lt: false, rt: false, menu: false, ls: false,
        up: false, down: false, left: false, right: false,
    }
    for (const pad of pads) {
        if (!pad?.connected || (pad.mapping !== 'standard' && pad.buttons.length < 16)) continue
        const btn = (i: number) => Boolean(pad.buttons[i]?.pressed)
        const trig = (i: number) => btn(i) || (pad.buttons[i]?.value ?? 0) >= TRIGGER_THRESHOLD
        const [x = 0, y = 0] = pad.axes
        const horizontal = Math.abs(x) > Math.abs(y)
        state.a ||= btn(BTN_A)
        state.x ||= btn(BTN_X)
        state.y ||= btn(BTN_Y)
        state.lt ||= trig(BTN_LT)
        state.rt ||= trig(BTN_RT)
        state.menu ||= btn(BTN_MENU)
        state.ls ||= btn(BTN_LS)
        state.up ||= btn(12) || (!horizontal && y <= -STICK_THRESHOLD)
        state.down ||= btn(13) || (!horizontal && y >= STICK_THRESHOLD)
        state.left ||= btn(14) || (horizontal && x <= -STICK_THRESHOLD)
        state.right ||= btn(15) || (horizontal && x >= STICK_THRESHOLD)
    }
    return state
}

function actionLabel(key: OskKey, t: (k: string) => string, upper: boolean): string {
    if (key.kind === 'char') {
        return keyCharacter(key, upper)
    }
    switch (key.action) {
    case 'backspace': return '⌫'
    case 'shift': return upper ? '⇪' : '⇧'
    case 'space': return t('osk.space')
    case 'cursor_left': return '◀'
    case 'cursor_right': return '▶'
    case 'done': return t('osk.done')
    case 'page':
        return key.page === 'letters' ? 'abc' : key.page === 'symbols' ? '&123' : 'àéñ'
    default: return ''
    }
}

function ariaLabel(key: OskKey, t: (k: string) => string, upper: boolean): string {
    if (key.kind === 'char') {
        return keyCharacter(key, upper)
    }
    switch (key.action) {
    case 'backspace': return t('osk.backspace')
    case 'shift': return t('osk.shift')
    case 'space': return t('osk.space')
    case 'cursor_left': return t('osk.cursorLeft')
    case 'cursor_right': return t('osk.cursorRight')
    case 'done': return t('osk.done')
    case 'page':
        return key.page === 'letters' ? t('osk.letters') : key.page === 'symbols' ? t('osk.symbols') : t('osk.accents')
    default: return ''
    }
}

export default function OnScreenKeyboard(props: OnScreenKeyboardProps) {
    const { t } = useTranslation()
    const { onSubmit, onCancel, maxLength } = props
    const [state, setState] = React.useState<OskState>(() => createOskState(props.initialValue, props.initialCursor))
    const stateRef = React.useRef(state)
    stateRef.current = state
    const closedRef = React.useRef(false)

    const submit = React.useCallback(() => {
        if (closedRef.current) return
        closedRef.current = true
        onSubmit(stateRef.current.text)
    }, [onSubmit])

    const cancel = React.useCallback(() => {
        if (closedRef.current) return
        closedRef.current = true
        onCancel()
    }, [onCancel])

    const press = React.useCallback((key: OskKey) => {
        const result = pressOskKey(stateRef.current, key, maxLength)
        stateRef.current = result.state
        setState(result.state)
        if (result.done) {
            submit()
        }
    }, [maxLength, submit])

    const update = React.useCallback((fn: (s: OskState) => OskState) => {
        const next = fn(stateRef.current)
        stateRef.current = next
        setState(next)
    }, [])

    // Gamepad polling. Buttons already held when the keyboard opens (the A that opened it) are ignored until released.
    React.useEffect(() => {
        if (typeof navigator === 'undefined' || !navigator.getGamepads) {
            return
        }
        const initial = readPad(navigator.getGamepads())
        const nav = (c: PadControl) => new OskRepeater(OSK_NAV_REPEAT_DELAY_MS, OSK_NAV_REPEAT_MS, initial[c])
        const once = (c: PadControl) => new OskRepeater(0, 0, initial[c])
        const repeaters: Record<PadControl, OskRepeater> = {
            a: once('a'),
            x: new OskRepeater(OSK_DELETE_REPEAT_DELAY_MS, OSK_DELETE_REPEAT_MS, initial.x),
            y: nav('y'),
            lt: nav('lt'),
            rt: nav('rt'),
            menu: once('menu'),
            ls: once('ls'),
            up: nav('up'),
            down: nav('down'),
            left: nav('left'),
            right: nav('right'),
        }
        const timer = window.setInterval(() => {
            if (closedRef.current || document.hidden || !document.hasFocus()) {
                return
            }
            const pad = readPad(navigator.getGamepads())
            const now = performance.now()
            const fired = (c: PadControl) => repeaters[c].update(pad[c], now)

            if (fired('menu')) { submit(); return }
            if (fired('a')) press(focusedKey(stateRef.current))
            if (fired('x')) update((s) => ({ ...s, ...deleteBackward(s) }))
            if (fired('y')) update((s) => ({ ...s, ...insertText(s, ' ', maxLength) }))
            if (fired('lt')) update((s) => ({ ...s, ...moveCursor(s, -1) }))
            if (fired('rt')) update((s) => ({ ...s, ...moveCursor(s, 1) }))
            if (fired('ls')) update(toggleOskCase)
            for (const dir of ['up', 'down', 'left', 'right'] as OskDirection[]) {
                if (fired(dir)) {
                    update((s) => ({ ...s, focus: moveOskFocus(getOskLayout(s.page), s.focus, dir) }))
                }
            }
        }, 16)
        return () => window.clearInterval(timer)
    }, [press, update, submit, maxLength])

    // Physical keyboard: type straight into the buffer, Enter confirms, Escape cancels.
    // Captured on window so global shortcuts and the input behind the dialog never see these keys.
    React.useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.ctrlKey || event.metaKey || event.altKey) return
            let handled = true
            if (event.key === 'Escape') cancel()
            else if (event.key === 'Enter') submit()
            else if (event.key === 'Backspace') update((s) => ({ ...s, ...deleteBackward(s) }))
            else if (event.key === 'ArrowLeft') update((s) => ({ ...s, ...moveCursor(s, -1) }))
            else if (event.key === 'ArrowRight') update((s) => ({ ...s, ...moveCursor(s, 1) }))
            else if (Array.from(event.key).length === 1) update((s) => ({ ...s, ...insertText(s, event.key, maxLength) }))
            else handled = false
            if (handled) {
                event.preventDefault()
                event.stopPropagation()
            }
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
    }, [cancel, submit, update, maxLength])

    const layout = getOskLayout(state.page)
    const before = state.text.slice(0, state.cursor)
    const after = state.text.slice(state.cursor)
    let pageKeyIndex = 0

    return (
        <div className="xs-osk-backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) cancel() }}>
            <div
                className="xs-osk"
                role="dialog"
                aria-modal="true"
                aria-label={t('osk.title')}
                data-gamepad-osk=""
            >
                <div className="xs-osk-field" dir={props.dir ?? 'ltr'} aria-live="polite">
                    {state.text === '' && props.placeholder ? (
                        <span className="xs-osk-placeholder"><span className="xs-osk-caret" />{props.placeholder}</span>
                    ) : (
                        <span className="xs-osk-text">{before}<span className="xs-osk-caret" />{after}</span>
                    )}
                </div>

                <div className="xs-osk-grid" dir="ltr">
                    {layout.map((row, rowIndex) => (
                        <div className="xs-osk-row" key={state.page + rowIndex}>
                            {row.map((key, keyIndex) => {
                                const focused = state.focus.row === rowIndex && state.focus.key === keyIndex
                                const pageAttr = key.kind === 'action' && key.action === 'page'
                                    ? (pageKeyIndex++ === 0 ? { 'data-gamepad-page-prev': '' } : { 'data-gamepad-page-next': '' })
                                    : {}
                                const classes = ['xs-osk-key']
                                if (focused) classes.push('is-focused')
                                if (key.kind === 'action') classes.push('is-action', 'xs-osk-' + key.action)
                                if (key.kind === 'action' && key.action === 'shift' && state.upper) classes.push('is-active')
                                return (
                                    <button
                                        key={keyIndex}
                                        type="button"
                                        tabIndex={-1}
                                        className={classes.join(' ')}
                                        style={{ flexGrow: key.span, flexBasis: 0 }}
                                        aria-label={ariaLabel(key, t, state.upper)}
                                        {...pageAttr}
                                        // Keep focus on the edited field so the app's focus restore works on close.
                                        onMouseDown={(e) => e.preventDefault()}
                                        onClick={() => {
                                            update((s) => ({ ...s, focus: { row: rowIndex, key: keyIndex } }))
                                            press(key)
                                        }}
                                    >
                                        {actionLabel(key, t, state.upper)}
                                    </button>
                                )
                            })}
                        </div>
                    ))}
                </div>

                <div className="xs-osk-footer">
                    <div className="xs-osk-hints" aria-hidden="true">
                        <span><b>A</b> {t('osk.hintType')}</span>
                        <span><b>X</b> {t('osk.backspace')}</span>
                        <span><b>Y</b> {t('osk.space')}</span>
                        <span><b>LT/RT</b> {t('osk.hintCursor')}</span>
                        <span><b>LS</b> {t('osk.shift')}</span>
                        <span><b>LB/RB</b> {t('osk.hintPages')}</span>
                        <span><b>☰</b> {t('osk.done')}</span>
                        <span><b>B</b> {t('osk.cancel')}</span>
                    </div>
                    <button
                        type="button"
                        tabIndex={-1}
                        className="xs-osk-close"
                        data-gamepad-cancel=""
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={cancel}
                    >
                        {t('osk.cancel')}
                    </button>
                </div>
            </div>
        </div>
    )
}
