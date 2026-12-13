import type { ServerDisconnectReason } from './disconnectReason'

/** Why a stream ended without the user asking for it. */
export type StreamEndCause =
    | 'outOfTime'
    | 'newSession'
    | 'idle'
    | 'serverEnded'
    | 'connectionLost'
    | 'startFailed'
    | 'notIncluded'
    | 'consoleOffline'

/** How long a dropped connection may try to recover before the session counts as lost. */
export const STREAM_RECOVERY_TIMEOUT_MS = 15000

/** Window event the stream page sends when its end-of-session dialog opens or closes (detail: boolean). */
export const STREAM_END_DIALOG_EVENT = 'xenonstream:stream-end-dialog'

/** Why a stream could not start, from the error of the request. */
export function causeFromStartError(error: unknown): StreamEndCause {
    return (error as { name?: unknown } | null | undefined)?.name === 'NoEntitlement' ? 'notIncluded' : 'startFailed'
}

export function causeFromServerReason(reason: ServerDisconnectReason): StreamEndCause {
    switch (reason) {
        case 'KickForOutOfStreamingTime': return 'outOfTime'
        case 'KickByNewSession': return 'newSession'
        case 'KickForBeingIdle': return 'idle'
        default: return 'serverEnded'
    }
}

/** Trying again makes no sense when the account has run out of cloud time or does not include the game. */
export function canRetry(cause: StreamEndCause): boolean {
    return cause !== 'outOfTime' && cause !== 'notIncluded'
}

/** Translation key of the message shown for a cause. */
export function streamEndMessageKey(cause: StreamEndCause): string {
    // This one already has a full explanation, translated in every language.
    if (cause === 'consoleOffline') return 'errors.unableToStartStreamSession'
    return 'streamEnd.' + cause
}

export type ClosedAction = 'none' | 'leave' | 'dialog'

/**
 * What to do when the player reports the connection closed.
 * - The end dialog is already up: nothing more.
 * - The user ended the stream: go back as before.
 * - Anything else: show the dialog instead of leaving without a word.
 */
export function actionOnClosed(dialogShown: boolean, userRequested: boolean): ClosedAction {
    if (dialogShown) return 'none'
    if (userRequested) return 'leave'
    return 'dialog'
}

function httpReason(body: unknown): string {
    let reason = body
    if (typeof body === 'string') {
        try {
            reason = JSON.parse(body)
        } catch {
            return ''
        }
    }
    const r = reason as { code?: unknown; message?: unknown } | null | undefined
    const parts = [r?.code, r?.message].filter((part) => typeof part === 'string' && part !== '')
    return parts.length > 0 ? ': ' + parts.join(' ') : ''
}

/** Short, single-line error details for the dialog, never longer than `max` characters. */
export function formatEndDetails(error: unknown, max = 240): string | undefined {
    if (error === undefined || error === null) return undefined
    let text: string
    if (typeof error === 'string') {
        text = error
    } else if (error instanceof Error) {
        text = error.message
    } else {
        const e = error as Record<string, unknown>
        if (typeof e.status === 'number') {
            // A refused request: the address holds the session id and means nothing to the user, the reason does.
            text = 'HTTP ' + String(e.status) + httpReason(e.body)
        } else if (typeof e.code === 'string' || typeof e.message === 'string') {
            text = [e.code ? '[' + String(e.code) + ']' : '', e.message ? String(e.message) : ''].filter(Boolean).join(' ')
        } else {
            try {
                text = JSON.stringify(error)
            } catch {
                text = String(error)
            }
        }
    }
    text = text.replace(/\s+/g, ' ').trim()
    if (text === '' || text === '{}') return undefined
    return text.length > max ? text.slice(0, max - 1) + '…' : text
}
