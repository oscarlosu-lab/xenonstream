import React from 'react'
import { useTranslation } from 'react-i18next'
import Button from './button'
import { ASK_DIALOG_EVENT, registerAskHost, type AskRequest } from '../../lib/confirm'

/** Shows the questions asked with `askConfirm` / `askText`. Works with the pad (A / B), the keyboard and the mouse. */
function AskDialogHost() {
    const { t } = useTranslation()
    const [request, setRequest] = React.useState<AskRequest | undefined>(undefined)
    const [text, setText] = React.useState('')
    const pending = React.useRef<AskRequest | undefined>(undefined)
    const opener = React.useRef<HTMLElement | null>(null)
    const dialog = React.useRef<HTMLDivElement | null>(null)

    const finish = React.useCallback((answer: string | null) => {
        const current = pending.current
        if (!current) return
        pending.current = undefined
        setRequest(undefined)
        const back = opener.current
        opener.current = null
        if (back && back.isConnected) window.setTimeout(() => back.focus(), 0)
        current.resolve(answer)
    }, [])

    React.useEffect(() => {
        const unregister = registerAskHost((next) => {
            // One question at a time: a second one while the first is up counts as backing out.
            if (pending.current) {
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
        }
    }, [])

    const open = request !== undefined
    React.useEffect(() => {
        if (!open) return undefined
        window.dispatchEvent(new CustomEvent(ASK_DIALOG_EVENT, { detail: true }))
        dialog.current?.querySelector<HTMLElement>('[data-gamepad-initial-focus]')?.focus()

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

    if (!request) return null

    const asksText = request.text !== undefined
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
                        initialFocus={ true }
                        onClick={ () => finish(text) }
                    />
                    <Button
                        label={ t('osk.cancel') }
                        className="btn"
                        dataGamepadCancel={ true }
                        onClick={ () => finish(null) }
                    />
                </form>
            </div>
        </div>
    )
}

export default AskDialogHost
