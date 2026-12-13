/** Waiting time of the cloud queue, e.g. "1 minute(s), 5 second(s)". Empty when there is nothing left to wait. */
export function formatWaitingTime(rawSeconds: number, t: (key: string) => string): string {
    const total = Number.isFinite(rawSeconds) ? Math.max(0, Math.floor(rawSeconds)) : 0
    const parts: Array<[number, string]> = [
        [Math.floor(total / 3600), 'streamWindow.timeHours'],
        [Math.floor((total % 3600) / 60), 'streamWindow.timeMinutes'],
        [total % 60, 'streamWindow.timeSeconds'],
    ]
    return parts.filter(([value]) => value > 0).map(([value, key]) => value + ' ' + t(key)).join(', ')
}

/** The whole line of the loading screen: the time while there is some, then that it takes longer than expected. */
export function waitingTimeLine(rawSeconds: number, t: (key: string) => string): string {
    const time = formatWaitingTime(rawSeconds, t)
    return time === '' ? t('streamWindow.itsTakingALittleLonger') : t('streamWindow.estimatedWaitingTimeMessage') + ' ' + time
}
