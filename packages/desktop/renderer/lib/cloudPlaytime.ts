import { CLOUD_USAGE_TICK_MS } from '../../shared/cloudUsage'

// A gap longer than this between ticks means the device slept or the page froze: that time is not play time.
const MAX_GAP_MS = CLOUD_USAGE_TICK_MS * 2

export type PlaytimeReporter = (startedAt: number, endedAt: number) => void

/**
 * Counts cloud play time while a stream shows a picture. Call it at the first video frame; the returned
 * function stops counting (safe to call more than once). The time is reported every CLOUD_USAGE_TICK_MS
 * and once more when it stops, so a crash loses at most one tick.
 */
export function startCloudPlaytime(report: PlaytimeReporter, now: () => number = Date.now): () => void {
    let last = now()
    let stopped = false

    const flush = () => {
        const current = now()
        if (current > last) {
            report(last, Math.min(current, last + MAX_GAP_MS))
        }
        last = current
    }

    const timer = setInterval(flush, CLOUD_USAGE_TICK_MS)

    return () => {
        if (stopped) return
        stopped = true
        clearInterval(timer)
        flush()
    }
}
