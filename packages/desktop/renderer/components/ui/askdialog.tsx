import React from 'react'
import { useTranslation } from 'react-i18next'
import Button from './button'
import { ASK_DIALOG_EVENT, registerAskHost, type AskRequest } from '../../lib/confirm'

// More than this at once is the same problem repeating
const MAX_WAITING_NOTICES = 5

/** Shows the questions asked with `askConfirm` / `askText` and the messages of `showNotice`. Works with the pad (A / B), the keyboard and the mouse. */
function AskDialogHost() {
    const { t } = useTranslation()
    const [request, setRequest] = React.useState<AskRequest | undefined>(undefined)
    const [text, setText] = React.useState('')
    const pending = React.useRef<AskRequest | undefined>(undefined)
    const waiting = React.useRef<AskRequest[]>([])
    const opener = React.useRef<HTMLElement | null>(null)
    const dialog = React.useRef<HTMLDivElement | null>(null)

    const finish = React.useCallback((answer: string | null) => {
        const current = pending.current
        if (!current) return
        const following = waiting.current.shift()
        if (following) {
            pending.current = following
            setText('')
            setRequest(following)
            current.resolve(answer)
            return
        }
        pending.current = undefined
        setRequest(undefined)
        const back = opener.current
        opener.current = null
        if (back && back.isConnected) window.setTimeout(() => back.focus(), 0)
        current.resolve(answer)
    }, [])

    React.useEffect(() => {
        const unregister = registerAskHost((next) => {
            // One at a time: a notice waits for its turn, a second question counts as backing out.
            if (pending.current) {
                const repeated = [pending.current, ...waiting.current].some((entry) => entry.message === next.message && entry.detail === next.detail)
                if (next.notice && !repeated && waiting.current.length < MAX_WAITING_NOTICES) {
                    waiting.current.push(next)
                    return
                }
                next.resolve(null)
                return
            }
            pending.current = next
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
            setText(next.text ?? '')
            setRequest(next)
        })
        return () => {
            unregister()
            pending.current?.resolve(null)
            pending.current = undefined
            waiting.current.splice(0).forEach((entry) => entry.resolve(null))
        }
    }, [])

    const open = request !== undefined
    React.useEffect(() => {
        if (!open) return undefined
        window.dispatchEvent(new CustomEvent(ASK_DIALOG_EVENT, { detail: true }))
        // Captured on window so the stream behind never receives these keys. The browser still handles them here.
        const onKeyDown = (event: KeyboardEvent) => {
            const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]')
            if (dialogs[dialogs.length - 1] !== dialog.current) return
            event.stopPropagation()
            if (event.key === 'Escape') {
                event.preventDefault()
                finish(null)
            }
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => {
            window.removeEventListener('keydown', onKeyDown, true)
            window.dispatchEvent(new CustomEvent(ASK_DIALOG_EVENT, { detail: false }))
        }
    }, [open, finish])

    // Also when one notice follows another
    React.useEffect(() => {
        if (request) dialog.current?.querySelector<HTMLElement>('[data-gamepad-initial-focus]')?.focus()
    }, [request])

    if (!request) return null

    const asksText = request.text !== undefined
    const cancelLabel = request.cancelLabel ?? (request.notice ? undefined : t('osk.cancel'))
    // A notice can appear while the user is pressing A: that press must not start anything.
    const startsOnCancel = request.notice === true && cancelLabel !== undefined
    return (
        <div
            ref={ dialog }
            className="component_titleoptions component_askdialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="component_askdialog_message"
            onMouseDown={ (event) => { if (event.target === event.currentTarget) finish(null) } }
        >
            <div className="component_titleoptions_panel">
                <form onSubmit={ (event) => { event.preventDefault(); finish(text) } }>
                    <h2 id="component_askdialog_message">{ request.message }</h2>
                    { request.detail ? (
                        // The right stick scrolls it
                        <div className="component_askdialog_detail" data-gamepad-scroll={ true }>{ request.detail }</div>
                    ) : null }
                    { asksText ? (
                        <input
                            type="text"
                            className="text"
                            aria-labelledby="component_askdialog_message"
                            value={ text }
                            maxLength={ request.maxLength }
                            onChange={ (event) => setText(event.target.value) }
                        />
                    ) : null }
                    <Button
                        label={ request.confirmLabel }
                        className="btn-primary"
                        initialFocus={ !startsOnCancel }
                        dataGamepadCancel={ cancelLabel === undefined }
                        onClick={ () => finish(text) }
                    />
                    { cancelLabel !== undefined ? (
                        <Button
                            label={ cancelLabel }
                            className="btn"
                            initialFocus={ startsOnCancel }
                            dataGamepadCancel={ true }
                            onClick={ () => finish(null) }
                        />
                    ) : null }
                    { request.secondaryLabel !== undefined ? (
                        <Button
                            label={ request.secondaryLabel }
                            className="btn"
                            onClick={ () => finish('__secondary__') }
                        />
                    ) : null }
                </form>
            </div>
        </div>
    )
}

export default AskDialogHost
