import React from 'react'
import Ipc from '../../lib/ipc'
import { showNoticeChoice } from '../../lib/confirm'

interface MainNotice {
    id: string;
    message: string;
    detail?: string;
    closeLabel: string;
    confirmLabel?: string;
    secondaryLabel?: string;
}

/** Shows the messages of the main process (updates, sign-in problems). They wait until the user leaves a stream. */
function MainNotices({ hold }: { hold: boolean }) {
    const [waiting, setWaiting] = React.useState<MainNotice[]>([])
    const seen = React.useRef<Set<string>>(new Set())

    React.useEffect(() => {
        const listener = Ipc.onAction('app', 'onNotice', (_event: unknown, notice: MainNotice) => {
            Ipc.send('app', 'noticeReceived', { id: notice.id }).catch(() => undefined)
            // Sent again until the app knows it arrived
            if (seen.current.has(notice.id)) return
            seen.current.add(notice.id)
            setWaiting((list) => [...list, notice])
        })
        return () => Ipc.removeListener('app', listener)
    }, [])

    React.useEffect(() => {
        if (hold || waiting.length === 0) return
        setWaiting([])
        for (const notice of waiting) {
            void showNoticeChoice(notice).then((choice) => {
                return Ipc.send('app', 'noticeAnswered', { id: notice.id, confirmed: choice === 'confirm', choice })
            }).catch(() => undefined)
        }
    }, [hold, waiting])

    return null
}

export default MainNotices
