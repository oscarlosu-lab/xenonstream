import { dialog } from 'electron'
import crypto from 'node:crypto'

// Messages from the main process, shown inside the app so a controller can read and close them. A native dialog is
// only used when there is no page to show them (no window, or the page never answers).

export type NoticeChoice = 'confirm' | 'secondary' | 'close' | 'dismissed'

export interface AppNotice {
    message: string;
    detail?: string;
    closeLabel: string;
    /** When set, the message is a question: this is the button that goes ahead. */
    confirmLabel?: string;
    /** Optional 3rd button (e.g. "Skip this version"). */
    secondaryLabel?: string;
    type?: 'info' | 'error' | 'warning';
}

/** The part of the application this needs. */
interface NoticeOwner {
    _mainWindow?: {
        isDestroyed?(): boolean;
        on?(event: string, listener: (...args: any[]) => void): void;
        removeListener?(event: string, listener: (...args: any[]) => void): void;
        webContents?: {
            send(channel: string, args: unknown): void;
            on?(event: string, listener: (...args: any[]) => void): void;
            removeListener?(event: string, listener: (...args: any[]) => void): void;
        };
    };
}

const RESEND_MS = 500
// The page may still be loading when the first message is ready
export const NOTICE_PAGE_TIMEOUT_MS = 15_000

interface PendingNotice {
    received: () => void;
    resolve: (choice: NoticeChoice) => void;
}

const pending = new Map<string, PendingNotice>()

async function showNative(notice: AppNotice): Promise<NoticeChoice> {
    const buttons = notice.confirmLabel
        ? (notice.secondaryLabel ? [notice.confirmLabel, notice.closeLabel, notice.secondaryLabel] : [notice.confirmLabel, notice.closeLabel])
        : [notice.closeLabel]
    const { response } = await dialog.showMessageBox({
        type: notice.type ?? 'info',
        message: notice.message,
        detail: notice.detail,
        buttons,
        defaultId: 0,
        cancelId: notice.confirmLabel ? 1 : 0,
    })
    if (notice.confirmLabel !== undefined && response === 0) return 'confirm'
    if (notice.secondaryLabel !== undefined && response === 2) return 'secondary'
    return 'close'
}

/** Resolves to 'confirm', 'secondary', or 'close'. */
export function showAppNoticeChoice(owner: unknown, notice: AppNotice): Promise<NoticeChoice> {
    const winRef = () => (owner as NoticeOwner | undefined)?._mainWindow
    const page = () => {
        const win = winRef()
        return win && win.isDestroyed?.() !== true ? win.webContents : undefined
    }
    if (page() === undefined) {
        return showNative(notice)
    }

    return new Promise((resolve, reject) => {
        // Only the app's own window gets the id, so nobody else can answer.
        const id = crypto.randomUUID()
        let startedAt = Date.now()
        let received = false
        let settled = false
        let timer: ReturnType<typeof setInterval> | undefined
        const win = winRef()
        const wc = page()

        const stopTimer = () => {
            if (timer !== undefined) {
                clearInterval(timer)
                timer = undefined
            }
        }
        const cleanup = () => {
            stopTimer()
            pending.delete(id)
            win?.removeListener?.('closed', onClosed)
            wc?.removeListener?.('destroyed', onClosed)
            wc?.removeListener?.('did-start-navigation', onNavigate)
        }
        const send = () => {
            if (settled) return
            const target = page()
            if (target === undefined || Date.now() - startedAt >= NOTICE_PAGE_TIMEOUT_MS) {
                settled = true
                cleanup()
                showNative(notice).then(resolve, reject)
                return
            }
            target.send('app', { action: 'onNotice', id: 0, data: { id, ...notice } })
        }
        const onClosed = () => {
            if (settled) return
            settled = true
            cleanup()
            resolve('dismissed')
        }
        const onNavigate = (_event: unknown, _url: unknown, isInPlace?: boolean, isMainFrame?: boolean) => {
            if (settled || !received || isInPlace === true || isMainFrame === false) return
            received = false
            startedAt = Date.now()
            stopTimer()
            timer = setInterval(send, RESEND_MS)
        }

        win?.on?.('closed', onClosed)
        wc?.on?.('destroyed', onClosed)
        wc?.on?.('did-start-navigation', onNavigate)

        timer = setInterval(send, RESEND_MS)
        pending.set(id, {
            received: () => {
                received = true
                stopTimer()
            },
            resolve: (choice) => {
                if (settled) return
                settled = true
                cleanup()
                resolve(choice)
            },
        })
        send()
    })
}

/** Resolves to true when the user chose `confirmLabel`, false when they closed the message. */
export function showAppNotice(owner: unknown, notice: AppNotice): Promise<boolean> {
    return showAppNoticeChoice(owner, notice).then((choice) => choice === 'confirm')
}

/** The page has the message and will show it. */
export function noticeReceived(id: unknown): void {
    if (typeof id === 'string') pending.get(id)?.received()
}

export function noticeAnswered(id: unknown, answer: unknown): void {
    if (typeof id !== 'string') return
    const choice: NoticeChoice =
        answer === true || answer === 'confirm'
            ? 'confirm'
            : answer === 'secondary'
                ? 'secondary'
                : 'close'
    pending.get(id)?.resolve(choice)
}
