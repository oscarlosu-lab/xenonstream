import React from 'react'
import { useTranslation } from 'react-i18next'
import Button from './button'
import { canRetry, STREAM_END_DIALOG_EVENT, streamEndMessageKey, type StreamEndCause } from '../../../shared/streamEnd'

interface StreamEndDialogProps {
    cause: StreamEndCause;
    details?: string;
    onRetry: () => void;
    onLeave: () => void;
}

/** Console-style notice shown when a stream ends without the user asking for it. Works with the pad (A / B). */
function StreamEndDialog({ cause, details, onRetry, onLeave }: StreamEndDialogProps) {
    const { t } = useTranslation()
    const retry = canRetry(cause)

    return (
        <div
            className="component_titleoptions component_streamend"
            role="dialog"
            aria-modal="true"
            aria-labelledby="component_streamend_title"
        >
            <div className="component_titleoptions_panel">
                <h2 id="component_streamend_title">{ t('streamEnd.title') }</h2>
                <p>{ t(streamEndMessageKey(cause)) }</p>
                { details ? <p className="component_streamend_details">{ t('errors.details') } { details }</p> : null }
                { retry ? (
                    <Button
                        label={ <span><i className="fa-solid fa-rotate-right"></i>&nbsp; { t('streamEnd.retry') }</span> }
                        className="btn-primary"
                        initialFocus={ true }
                        onClick={ onRetry }
                    />
                ) : null }
                <Button
                    label={ <span><i className="fa-solid fa-arrow-left"></i>&nbsp; { t('streamEnd.back') }</span> }
                    className={ retry ? 'btn-cancel' : 'btn-primary' }
                    initialFocus={ !retry }
                    dataGamepadCancel={ true }
                    onClick={ onLeave }
                />
            </div>
        </div>
    )
}

/** Tells the app shell whether the notice is up, so the pad can drive it on the stream route. */
export function notifyStreamEndDialog(open: boolean): void {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') return
    window.dispatchEvent(new CustomEvent(STREAM_END_DIALOG_EVENT, { detail: open }))
}

/** Small banner while a dropped connection tries to come back. */
export function StreamRecoveringBanner() {
    const { t } = useTranslation()
    return (
        <div className="component_streamrecovering" role="status" aria-live="polite">
            <i className="fa-solid fa-wifi"></i>&nbsp; { t('streamEnd.recovering') }
        </div>
    )
}

export default StreamEndDialog
