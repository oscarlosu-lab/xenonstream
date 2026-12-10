import React from 'react'
import Ipc from '../../../lib/ipc'
import OnScreenKeyboard from './keyboard'
import {
    isOskInputType,
    normalizeOskMode,
    OSK_OPEN_EVENT,
    OskMode,
    OskOpenEventDetail,
} from '../../../../shared/oskLayout'

/** Writes a value the way a user would, so React's onChange fires (native setter + `input` event). */
export function setInputValueAsUser(input: HTMLInputElement, value: string): void {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
    if (descriptor && typeof descriptor.set === 'function') {
        descriptor.set.call(input, value)
    } else {
        input.value = value
    }
    input.dispatchEvent(new Event('input', { bubbles: true }))
}

/** Asks for a keyboard for `input`, honouring the user's on-screen keyboard setting. */
export function requestOnScreenKeyboard(input: HTMLInputElement): void {
    if (typeof window === 'undefined') return
    window.dispatchEvent(new CustomEvent<OskOpenEventDetail>(OSK_OPEN_EVENT, { detail: { input } }))
}

function showSteamKeyboard(): Promise<boolean> {
    return Promise.resolve(Ipc.send('app', 'showOnScreenKeyboard'))
        .then((shown) => shown === true)
        .catch(() => false)
}

interface OpenState {
    input: HTMLInputElement
    value: string
    cursor: number
    dir: 'ltr' | 'rtl'
}

// Ignore open requests right after closing: the A press that confirmed the last key may still be seen by the
// app-wide navigation hook on the (re)focused field.
const REOPEN_GUARD_MS = 300

export default function OnScreenKeyboardHost({ mode }: { mode: OskMode | string | undefined }) {
    const [open, setOpen] = React.useState<OpenState | null>(null)
    const openRef = React.useRef<OpenState | null>(null)
    openRef.current = open
    const closedAtRef = React.useRef(0)
    const oskMode = normalizeOskMode(mode)

    React.useEffect(() => {
        const onOpen = (event: Event) => {
            const input = (event as CustomEvent<OskOpenEventDetail>).detail?.input
            if (!input || !(input instanceof HTMLInputElement) || !input.isConnected) return
            if (!isOskInputType(input.getAttribute('type')) || input.disabled || input.readOnly) return
            if (openRef.current || performance.now() - closedAtRef.current < REOPEN_GUARD_MS) return
            if (oskMode === 'off') return

            const openOwn = () => {
                const dir = typeof getComputedStyle === 'function' && getComputedStyle(input).direction === 'rtl' ? 'rtl' : 'ltr'
                setOpen({
                    input,
                    value: input.value,
                    cursor: input.selectionStart === input.selectionEnd && input.selectionEnd !== null ? input.selectionEnd : input.value.length,
                    dir,
                })
            }
            if (oskMode === 'steam') {
                void showSteamKeyboard()
                return
            }
            // auto: Steam's keyboard inside a Steam session (Steam Deck, Big Picture), ours everywhere else.
            void showSteamKeyboard().then((shown) => {
                if (!shown) openOwn()
            })
        }
        window.addEventListener(OSK_OPEN_EVENT, onOpen)
        return () => window.removeEventListener(OSK_OPEN_EVENT, onOpen)
    }, [oskMode])

    const close = React.useCallback(() => {
        closedAtRef.current = performance.now()
        setOpen(null)
    }, [])

    const onSubmit = React.useCallback((value: string) => {
        const current = openRef.current
        close()
        if (current && current.input.isConnected && current.input.value !== value) {
            setInputValueAsUser(current.input, value)
        }
    }, [close])

    if (!open) return null
    return (
        <OnScreenKeyboard
            initialValue={open.value}
            initialCursor={open.cursor}
            maxLength={open.input.maxLength}
            dir={open.dir}
            placeholder={open.input.placeholder}
            onSubmit={onSubmit}
            onCancel={close}
        />
    )
}
