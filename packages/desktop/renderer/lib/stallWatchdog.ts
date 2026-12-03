export interface StallWatchdogOptions {
    stallMs?: number;
    cooldownMs?: number;
    intervalMs?: number;
    isVisible?: () => boolean;
    onKeyframeRequested?: (stalledMs: number) => void;
}

/**
 * Monitors WebRTC inbound video stats and requests a keyframe over the xCloud
 * control channel as soon as decoding stalls while packets are still arriving,
 * reducing freeze recovery from ~3s (libwebrtc default PLI) to ~0.5s.
 */
export default function startStallWatchdog(
    xPlayer: any,
    options: StallWatchdogOptions = {},
): () => void {
    const stallMs = options.stallMs ?? 250
    const cooldownMs = options.cooldownMs ?? 1000
    const intervalMs = options.intervalMs ?? 100

    let lastDecoded = 0
    let lastBytes = 0
    let lastProgress = Date.now()
    let lastRequest = 0
    let busy = false

    const timer = setInterval(async () => {
        const pc = xPlayer?._webrtcClient
        const isVisible = options.isVisible
            ? options.isVisible()
            : (typeof document === 'undefined' || document.visibilityState === 'visible')
        if (busy || pc === undefined || pc.connectionState !== 'connected' || !isVisible) {
            return
        }

        busy = true
        try {
            const stats = await pc.getStats()
            stats.forEach((report: any) => {
                if (report.type !== 'inbound-rtp' || report.kind !== 'video') {
                    return
                }

                const now = Date.now()
                const decoded = report.framesDecoded || 0
                const bytesReceived = report.bytesReceived || 0
                const receiving = bytesReceived > lastBytes
                lastBytes = bytesReceived

                if (decoded !== lastDecoded || decoded === 0) {
                    lastDecoded = decoded
                    lastProgress = now
                    return
                }

                if (receiving && now - lastProgress >= stallMs && now - lastRequest >= cooldownMs) {
                    lastRequest = now
                    const stalledMs = Math.round(now - lastProgress)
                    console.warn('StallWatchdog: no video frames decoded for', stalledMs, 'ms while packets arrive. Requesting keyframe')
                    xPlayer.getChannelProcessor?.('control')?.requestKeyframeRequest?.()
                    options.onKeyframeRequested?.(stalledMs)
                }
            })
        } catch {
            // Ignore transient getStats errors during disconnect/renegotiation
        } finally {
            busy = false
        }
    }, intervalMs)

    return () => clearInterval(timer)
}
