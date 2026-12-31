/**
 * In-app replacement for `window.confirm` and `window.prompt`.
 * The native ones open a desktop dialog that a controller cannot answer, and Electron has no `prompt` at all.
 */
export interface AskRequest {
    message: string;
    /** Text of the button that goes ahead. */
    confirmLabel: string;
    /** When set, the dialog asks for a text and starts with this one. */
    text?: string;
    maxLength?: number;
    /** Longer text below the message. */
    detail?: string;
    /** A message rather than a question: it waits its turn, and the pad starts on the button that closes it. */
    notice?: boolean;
    /** Text of the button that backs out. Without it a notice only has `confirmLabel`. */
    cancelLabel?: string;
    /** Optional 3rd action button (e.g. "Skip this version"). */
    secondaryLabel?: string;
    /** Receives the text (empty for a plain question), or null when the user backs out. */
    resolve: (answer: string | null) => void;
}

/** Sent with `detail: true | false` when the dialog opens and closes, so a stream can pause its own input. */
export const ASK_DIALOG_EVENT = 'xenonstream:ask-dialog'

type AskHost = (request: AskRequest) => void
let host: AskHost | undefined

/** The mounted dialog registers here. Returns the function that takes it away again. */
export function registerAskHost(next: AskHost): () => void {
    host = next
    return () => {
        if (host === next) host = undefined
    }
}

export function askConfirm(message: string, confirmLabel: string): Promise<boolean> {
    const current = host
    if (!current) return Promise.resolve(window.confirm(message))
    return new Promise((resolve) => {
        current({ message, confirmLabel, resolve: (answer) => resolve(answer !== null) })
    })
}

/** Resolves to the text typed by the user, or null when they back out. */
export function askText(message: string, confirmLabel: string, text: string, maxLength?: number): Promise<string | null> {
    const current = host
    if (!current) return Promise.resolve(null)
    return new Promise((resolve) => {
        current({ message, confirmLabel, text, maxLength, resolve })
    })
}

export type NoticeChoice = 'confirm' | 'secondary' | 'close'

export interface Notice {
    message: string;
    detail?: string;
    closeLabel: string;
    /** When set, the notice offers to do something. */
    confirmLabel?: string;
    /** Optional 3rd action button. */
    secondaryLabel?: string;
}

/** In-app replacement for `window.alert` supporting an optional 3rd action button. */
export function showNoticeChoice({ message, detail, closeLabel, confirmLabel, secondaryLabel }: Notice): Promise<NoticeChoice> {
    const current = host
    if (!current) {
        const text = detail ? message + '\n\n' + detail : message
        if (confirmLabel) return Promise.resolve(window.confirm(text) ? 'confirm' : 'close')
        window.alert(text)
        return Promise.resolve('close')
    }
    return new Promise((resolve) => {
        current({
            message,
            detail,
            notice: true,
            confirmLabel: confirmLabel ?? closeLabel,
            cancelLabel: confirmLabel ? closeLabel : undefined,
            secondaryLabel,
            resolve: (answer) => {
                if (answer === '__secondary__') resolve('secondary')
                else if (confirmLabel !== undefined && answer !== null) resolve('confirm')
                else resolve('close')
            },
        })
    })
}

/** In-app replacement for `window.alert`. Resolves to true only when the user chose `confirmLabel`. */
export function showNotice(notice: Notice): Promise<boolean> {
    return showNoticeChoice(notice).then((choice) => choice === 'confirm')
}
