import { addLaunchMark, formatLaunchSummary, LaunchMark, LaunchSummary, mergeLaunchMarks, shouldUseEarlyIce, summarizeLaunch } from '../../shared/streamLaunch'
import { logStreamPath } from './streamPath'

// One launch at a time: the stream page records renderer marks here, main-process marks are merged in.
let rendererMarks: LaunchMark[] = []
let mainMarks: LaunchMark[] = []
let reported = false

export function beginLaunch(): void {
    rendererMarks = []
    mainMarks = []
    reported = false
    addLaunchMark(rendererMarks, 'click', Date.now())
}

export function markLaunch(name: string): void {
    if (addLaunchMark(rendererMarks, name, Date.now())) {
        console.log(`[launch-timing] ${name}`)
    }
}

export function setMainLaunchMarks(marks: unknown): void {
    if (Array.isArray(marks)) {
        mainMarks = marks as LaunchMark[]
    }
}

export function getLaunchSummary(): LaunchSummary | null {
    return summarizeLaunch(mergeLaunchMarks(rendererMarks, mainMarks))
}

// Writes the full breakdown to the stream-path log once, when the first frame is shown (or the launch ends).
export function reportLaunch(outcome: string): void {
    if (reported || rendererMarks.length === 0) {
        return
    }
    reported = true
    logStreamPath(`launch-timing ${outcome}: ${formatLaunchSummary(getLaunchSummary())}`)
}

// Set localStorage 'xenonstream.legacyLaunch' to '1' to launch with the old fixed timings (A/B measurements).
export function legacyLaunchEnabled(): boolean {
    try {
        return window.localStorage?.getItem('xenonstream.legacyLaunch') === '1'
    } catch {
        return false
    }
}

// ---- Early ICE fallback --------------------------------------------------------------------------

const EARLY_ICE_FAILURE_KEY = 'xenonstream.earlyIceFailureAt'

export function earlyIceAllowed(): boolean {
    try {
        const raw = window.localStorage?.getItem(EARLY_ICE_FAILURE_KEY)
        return shouldUseEarlyIce(raw ? Number(raw) : null, Date.now())
    } catch {
        return true
    }
}

export function recordEarlyIceFailure(): void {
    try {
        window.localStorage?.setItem(EARLY_ICE_FAILURE_KEY, String(Date.now()))
    } catch {
        // Storage unavailable: the next launch tries early ICE again.
    }
}

// ---- First video frame ---------------------------------------------------------------------------

type FrameVideo = HTMLVideoElement & { requestVideoFrameCallback?: (callback: () => void) => number }

function watchVideoElement(video: FrameVideo, onFrame: () => void): void {
    if (typeof video.requestVideoFrameCallback === 'function') {
        video.requestVideoFrameCallback(() => onFrame())
        return
    }
    if (video.readyState >= 2) {
        onFrame()
        return
    }
    video.addEventListener('loadeddata', () => onFrame(), { once: true })
}

// Calls onFrame once, when the first decoded video frame is presented.
export function watchFirstVideoFrame(peer: RTCPeerConnection | undefined, findVideo: () => HTMLVideoElement | null | undefined, onFrame: () => void): () => void {
    let stopped = false
    let fired = false
    const timers = new Set<ReturnType<typeof setTimeout>>()
    const fire = () => {
        if (stopped || fired) {
            return
        }
        fired = true
        onFrame()
    }
    const attach = (attempt: number) => {
        if (stopped || fired) {
            return
        }
        const video = findVideo()
        if (video) {
            watchVideoElement(video as FrameVideo, fire)
            return
        }
        if (attempt < 50) {
            const timer = setTimeout(() => {
                timers.delete(timer)
                attach(attempt + 1)
            }, 100)
            timers.add(timer)
        }
    }
    const onTrack = (event: RTCTrackEvent) => {
        if (event.track?.kind === 'video') {
            // The player creates its <video> in its own track handler; look for it right after.
            const timer = setTimeout(() => {
                timers.delete(timer)
                attach(0)
            }, 0)
            timers.add(timer)
        }
    }
    peer?.addEventListener?.('track', onTrack)
    return () => {
        stopped = true
        peer?.removeEventListener?.('track', onTrack)
        timers.forEach((timer) => clearTimeout(timer))
        timers.clear()
    }
}
