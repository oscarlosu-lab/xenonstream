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
