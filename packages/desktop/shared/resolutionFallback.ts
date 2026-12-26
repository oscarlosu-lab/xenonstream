// Automatic 1440p -> 1080p black-screen fallback controller. Pure logic (no Electron/DOM hard dependency).

export const RESOLUTION_FALLBACK_SOURCE = 1440
export const RESOLUTION_FALLBACK_TARGET = 1080
export const RESOLUTION_FALLBACK_KEYFRAME_MS = 3_000
export const RESOLUTION_FALLBACK_DOWNGRADE_MS = 6_000
export const RESOLUTION_FALLBACK_RECONNECT_MS = 8_500
const DEFAULT_POLL_MS = 250

export interface ResolutionFallbackOptions {
    hasVideoFrame: () => Promise<boolean> | boolean
    isConnected: () => boolean
    onRequestKeyframe: () => void
    onLiveDowngrade: (targetHeight: number) => void
    onReconnectAtFallback: (targetHeight: number) => void
    keyframeMs?: number
    downgradeMs?: number
    reconnectMs?: number
    pollMs?: number
    nowFn?: () => number
    setIntervalFn?: (fn: () => void, ms: number) => ReturnType<typeof setInterval>
    clearIntervalFn?: (timer: ReturnType<typeof setInterval>) => void
}

export interface ResolutionFallbackHandle {
    stop: () => void
    markFrameReceived: () => void
}

export function shouldArmResolutionFallback(
    resolution: number,
    videoEnabled: boolean | undefined,
    alreadyFellBack: boolean,
): boolean {
    return resolution === RESOLUTION_FALLBACK_SOURCE && videoEnabled !== false && !alreadyFellBack
}

/**
 * Watches a 1440p stream after WebRTC connects. If no decoded video frame arrives:
 *  - at keyframeMs (3 s): requests a keyframe over the control channel
 *  - at downgradeMs (6 s): sends a live resolution downgrade to 1080p + keyframe
 *  - at reconnectMs (8.5 s): stops watching and triggers a single clean reconnect at 1080p
 * Stops immediately and permanently as soon as a frame arrives or stop() is called.
 */
export function startResolutionFallbackWatch(options: ResolutionFallbackOptions): ResolutionFallbackHandle {
    const keyframeMs = options.keyframeMs ?? RESOLUTION_FALLBACK_KEYFRAME_MS
    const downgradeMs = options.downgradeMs ?? RESOLUTION_FALLBACK_DOWNGRADE_MS
    const reconnectMs = options.reconnectMs ?? RESOLUTION_FALLBACK_RECONNECT_MS
    const pollMs = options.pollMs ?? DEFAULT_POLL_MS
    const nowFn = options.nowFn ?? (() => Date.now())
    const setIntervalFn = options.setIntervalFn ?? ((fn, ms) => setInterval(fn, ms))
    const clearIntervalFn = options.clearIntervalFn ?? ((timer) => clearInterval(timer))

    let stopped = false
    let checking = false
    let connectedSinceMs: number | null = null
    let keyframeSent = false
    let liveDowngradeSent = false
    let reconnectSent = false

    const stop = () => {
        if (stopped) {
            return
        }
        stopped = true
        clearIntervalFn(timer)
    }

    const tick = async () => {
        if (stopped || checking) {
            return
        }
        checking = true
        try {
            const hasFrame = await options.hasVideoFrame()
            if (stopped) {
                return
            }
            if (hasFrame) {
                stop()
                return
            }

            if (!options.isConnected()) {
                connectedSinceMs = null
                return
            }

            const now = nowFn()
            if (connectedSinceMs === null) {
                connectedSinceMs = now
                return
            }

            const elapsed = now - connectedSinceMs
            if (!keyframeSent && elapsed >= keyframeMs) {
                keyframeSent = true
                options.onRequestKeyframe()
            }
            if (!liveDowngradeSent && elapsed >= downgradeMs) {
                liveDowngradeSent = true
                options.onLiveDowngrade(RESOLUTION_FALLBACK_TARGET)
            }
            if (!reconnectSent && elapsed >= reconnectMs) {
                reconnectSent = true
                stop()
                options.onReconnectAtFallback(RESOLUTION_FALLBACK_TARGET)
            }
        } catch {
            // Ignore transient WebRTC stats errors while watching for first frame
        } finally {
            checking = false
        }
    }

    const timer = setIntervalFn(() => {
        void tick()
    }, pollMs)

    return {
        stop,
        markFrameReceived: stop,
    }
}
