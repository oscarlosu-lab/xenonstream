export type FramePacingMode = 'off' | 'auto' | 'smooth'

export interface RtpPacerMetrics {
    mode: FramePacingMode;
    onScreenFps: number;
    meanFrameMs: number;
    stdFrameMs: number;
    maxGapMs: number;
    skippedFrames: number;
    addedLatencyMs: number;
}

const VALID_PACING_MODES = new Set<FramePacingMode>(['off', 'auto', 'smooth'])

const RTP_CLOCK_HZ = 90_000
const AUTO_QUANTILE = 0.90
const AUTO_MAX_DELAY_MS = 40
const SMOOTH_QUANTILE = 0.99
const SMOOTH_MAX_DELAY_MS = 100
// The delay follows network jitter quickly upwards and slowly downwards, so the
// presentation clock itself never jumps by a visible amount.
const DELAY_RISE_MS_PER_FRAME = 2
const DELAY_FALL_MS_PER_FRAME = 0.1
// Slack around a frame's due time. It keeps a source whose rate is close to the
// display's from flickering between "repeat" and "skip" on rAF timing noise.
const DUE_TOLERANCE_MS = 4
// A jump this large is a new RTP timeline or a long stall, not jitter.
const RESYNC_MS = 1000
const WINDOW_MS = 3000
const MAX_PRESENTED_SAMPLES = 120
const MAX_LATENESS_SAMPLES = 180
const MAX_QUEUE_FRAMES = 12

export function normalizeFramePacingMode(raw: unknown): FramePacingMode {
    if (typeof raw === 'string' && VALID_PACING_MODES.has(raw as FramePacingMode)) {
        return raw as FramePacingMode
    }
    return 'off'
}

/**
 * Pure RTP-clock presentation scheduler. Maps 90 kHz RTP timestamps onto the
 * local monotonic clock using the earliest recent arrival base, plus a bounded
 * delay that absorbs network jitter. A late frame never moves the schedule, so
 * latency cannot build up over a session.
 */
export class RtpPacingScheduler {
    private mode: FramePacingMode
    private hasBase = false
    private lastRtp = 0
    private rtpOffsetMs = 0
    private baseLocalMs = 0
    private baseWindowStartMs = 0
    private windowMinArrivalOffsetMs = Infinity
    private delayMs = 0
    private latenessSamples: number[] = []
    private presentedIntervals: number[] = []
    private addedLatencies: number[] = []
    private lastPresentedMs = 0
    private skippedFrames = 0

    constructor(mode: FramePacingMode) {
        this.mode = normalizeFramePacingMode(mode)
    }

    public setMode(mode: FramePacingMode): void {
        this.mode = normalizeFramePacingMode(mode)
        this.delayMs = Math.min(this.delayMs, this.getMaxDelayMs())
    }

    public getMode(): FramePacingMode {
        return this.mode
    }

    private getTargetQuantile(): number {
        return this.mode === 'smooth' ? SMOOTH_QUANTILE : AUTO_QUANTILE
    }

    private getMaxDelayMs(): number {
        return this.mode === 'smooth' ? SMOOTH_MAX_DELAY_MS : AUTO_MAX_DELAY_MS
    }

    /** Registers a received frame and returns its local due time. */
    public recordArrival(rtpTimestamp: number, arrivalMs: number): number {
        const rtpU32 = rtpTimestamp >>> 0
        if (!this.hasBase) {
            this.hasBase = true
            this.lastRtp = rtpU32
            this.rtpOffsetMs = 0
            this.baseLocalMs = arrivalMs
            this.baseWindowStartMs = arrivalMs
            this.windowMinArrivalOffsetMs = 0
        } else {
            // Signed 32-bit delta handles 90 kHz RTP wrap-around cleanly
            const deltaTicks = (rtpU32 - this.lastRtp) | 0
            this.lastRtp = rtpU32
            this.rtpOffsetMs += deltaTicks / (RTP_CLOCK_HZ / 1000)
        }

        const expectedZeroDelayMs = this.baseLocalMs + this.rtpOffsetMs
        const arrivalOffset = arrivalMs - expectedZeroDelayMs

        if (Math.abs(arrivalOffset) > RESYNC_MS) {
            // Move the media position, not the base, so queued frames stay in order
            this.rtpOffsetMs += arrivalOffset
            this.baseWindowStartMs = arrivalMs
            this.windowMinArrivalOffsetMs = 0
            this.latenessSamples = []
        } else if (arrivalOffset < 0) {
            // Frame arrived earlier than our current clock base: it is the new base
            this.baseLocalMs += arrivalOffset
        } else if (arrivalMs - this.baseWindowStartMs >= WINDOW_MS) {
            if (Number.isFinite(this.windowMinArrivalOffsetMs) && this.windowMinArrivalOffsetMs > 0) {
                this.baseLocalMs += this.windowMinArrivalOffsetMs * 0.25
            }
            this.baseWindowStartMs = arrivalMs
            this.windowMinArrivalOffsetMs = arrivalOffset
        } else if (arrivalOffset < this.windowMinArrivalOffsetMs) {
            this.windowMinArrivalOffsetMs = arrivalOffset
        }

        const lateness = Math.max(0, arrivalMs - (this.baseLocalMs + this.rtpOffsetMs))
        this.latenessSamples.push(lateness)
        if (this.latenessSamples.length > MAX_LATENESS_SAMPLES) {
            this.latenessSamples.shift()
        }

        const step = this.computeBaseDelayMs() - this.delayMs
        this.delayMs += Math.max(-DELAY_FALL_MS_PER_FRAME, Math.min(DELAY_RISE_MS_PER_FRAME, step))
        return this.dueAt(this.rtpOffsetMs)
    }

    /** Media position of the last recorded frame, for dueAt(). */
    public getMediaMs(): number {
        return this.rtpOffsetMs
    }

    /** Local due time of a media position under the current clock base and delay. */
    public dueAt(mediaMs: number): number {
        return this.baseLocalMs + mediaMs + this.delayMs
    }

    /**
     * Picks the frame to show now from queued media positions (oldest first).
     * Frames before the returned index are stale; -1 means nothing is due yet.
     */
    public pickDueIndex(mediaMs: readonly number[], nowMs: number): number {
        if (mediaMs.length === 0 || this.dueAt(mediaMs[0]) > nowMs + DUE_TOLERANCE_MS) {
            return -1
        }
        let index = 0
        while (index + 1 < mediaMs.length && this.dueAt(mediaMs[index + 1]) <= nowMs - DUE_TOLERANCE_MS) {
            index++
        }
        return index
    }

    private computeBaseDelayMs(): number {
        if (this.mode === 'off' || this.latenessSamples.length === 0) {
            return 0
        }
        const sorted = [...this.latenessSamples].sort((a, b) => a - b)
        const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * this.getTargetQuantile()))
        return Math.min(this.getMaxDelayMs(), sorted[idx])
    }

    public recordSkipped(count = 1): void {
        this.skippedFrames += count
    }

    public recordPresented(nowMs: number, arrivalMs: number): void {
        if (this.lastPresentedMs > 0) {
            const dt = nowMs - this.lastPresentedMs
            if (dt > 0 && dt < 2000) {
                this.presentedIntervals.push(dt)
                if (this.presentedIntervals.length > MAX_PRESENTED_SAMPLES) {
                    this.presentedIntervals.shift()
                }
            }
        }
        this.lastPresentedMs = nowMs

        const added = Math.max(0, nowMs - arrivalMs)
        this.addedLatencies.push(added)
        if (this.addedLatencies.length > MAX_PRESENTED_SAMPLES) {
            this.addedLatencies.shift()
        }
    }

    public getMetrics(): RtpPacerMetrics {
        const n = this.presentedIntervals.length
        if (n === 0) {
            return {
                mode: this.mode,
                onScreenFps: 0,
                meanFrameMs: 0,
                stdFrameMs: 0,
                maxGapMs: 0,
                skippedFrames: this.skippedFrames,
                addedLatencyMs: 0,
            }
        }

        let sum = 0
        let maxGap = 0
        for (const dt of this.presentedIntervals) {
            sum += dt
            if (dt > maxGap) maxGap = dt
        }
        const mean = sum / n

        let sqSum = 0
        for (const dt of this.presentedIntervals) {
            const diff = dt - mean
            sqSum += diff * diff
        }
        const std = Math.sqrt(sqSum / n)

        const addedSum = this.addedLatencies.reduce((acc, v) => acc + v, 0)
        const addedLatencyMs = this.addedLatencies.length > 0 ? addedSum / this.addedLatencies.length : 0

        return {
            mode: this.mode,
            onScreenFps: mean > 0 ? 1000 / mean : 0,
            meanFrameMs: mean,
            stdFrameMs: std,
            maxGapMs: maxGap,
            skippedFrames: this.skippedFrames,
            addedLatencyMs,
        }
    }
}

interface QueuedFrame {
    frame: any;
    arrivalMs: number;
    mediaMs: number;
    width: number;
    height: number;
}

/**
 * Browser/Electron RTP Frame Pacer using MediaStreamTrackProcessor + rAF.
 * Every VideoFrame is explicitly closed on presentation, eviction, or destroy().
 */
export class VideoFramePacer {
    private scheduler: RtpPacingScheduler
    private onPresentFrame: (frame: any, srcW: number, srcH: number) => void
    private queue: QueuedFrame[] = []
    private clonedTrack: MediaStreamTrack | null = null
    private reader: ReadableStreamDefaultReader<any> | null = null
    private rafId: number | null = null
    private destroyed = false

    constructor(
        video: HTMLVideoElement,
        mode: FramePacingMode,
        onPresentFrame: (frame: any, srcW: number, srcH: number) => void,
    ) {
        this.scheduler = new RtpPacingScheduler(mode)
        this.onPresentFrame = onPresentFrame
        this.start(video)
    }

    public setMode(mode: FramePacingMode): void {
        this.scheduler.setMode(mode)
    }

    public getMetrics(): RtpPacerMetrics {
        return this.scheduler.getMetrics()
    }

    private start(video: HTMLVideoElement): void {
        const ProcessorCtor = (typeof globalThis !== 'undefined' ? (globalThis as any).MediaStreamTrackProcessor : undefined)
        if (typeof ProcessorCtor !== 'function') {
            return
        }

        const stream = video.srcObject as MediaStream | null
        const tracks = stream?.getVideoTracks?.()
        if (!tracks || tracks.length === 0) {
            return
        }

        try {
            this.clonedTrack = tracks[0].clone()
            const processor = new ProcessorCtor({ track: this.clonedTrack })
            this.reader = processor.readable.getReader()
            void this.readLoop()
            this.scheduleRaf()
        } catch {
            this.destroy()
        }
    }

    private async readLoop(): Promise<void> {
        while (!this.destroyed && this.reader) {
            let result: ReadableStreamReadResult<any>
            try {
                result = await this.reader.read()
            } catch {
                break
            }
            if (result.done || !result.value) {
                break
            }

            const frame = result.value
            if (this.destroyed) {
                frame.close?.()
                break
            }

            try {
                this.enqueue(frame)
            } catch {
                frame.close?.()
            }
        }
    }

    private enqueue(frame: any): void {
        const nowMs = performance.now()
        const meta = typeof frame.metadata === 'function' ? frame.metadata() : undefined
        const rtpTs = typeof meta?.rtpTimestamp === 'number'
            ? meta.rtpTimestamp
            : Math.round(((frame.timestamp || 0) / 1000) * 90)
        this.scheduler.recordArrival(rtpTs, nowMs)

        this.queue.push({
            frame,
            arrivalMs: nowMs,
            mediaMs: this.scheduler.getMediaMs(),
            width: frame.displayWidth || frame.codedWidth || 0,
            height: frame.displayHeight || frame.codedHeight || 0,
        })

        while (this.queue.length > MAX_QUEUE_FRAMES) {
            const dropped = this.queue.shift()
            dropped?.frame?.close?.()
            this.scheduler.recordSkipped(1)
        }
    }

    private scheduleRaf(): void {
        if (this.destroyed || typeof requestAnimationFrame !== 'function') {
            return
        }
        this.rafId = requestAnimationFrame(() => {
            this.rafId = null
            if (this.destroyed) return
            this.scheduleRaf()
            this.tick()
        })
    }

    private tick(): void {
        if (this.queue.length === 0) {
            return
        }

        const nowMs = performance.now()
        const dueIndex = this.scheduler.pickDueIndex(this.queue.map((item) => item.mediaMs), nowMs)
        if (dueIndex < 0) {
            return
        }

        const ready = this.queue.splice(0, dueIndex + 1)
        const head = ready.pop()!
        for (const stale of ready) {
            stale.frame?.close?.()
        }
        this.scheduler.recordSkipped(ready.length)

        try {
            if (head.width > 0 && head.height > 0) {
                this.onPresentFrame(head.frame, head.width, head.height)
            }
            this.scheduler.recordPresented(nowMs, head.arrivalMs)
        } finally {
            head.frame?.close?.()
        }
    }

    public destroy(): void {
        if (this.destroyed) return
        this.destroyed = true

        if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(this.rafId)
            this.rafId = null
        }

        if (this.reader) {
            void this.reader.cancel().catch(() => {})
            this.reader = null
        }

        if (this.clonedTrack) {
            this.clonedTrack.stop()
            this.clonedTrack = null
        }

        while (this.queue.length > 0) {
            const item = this.queue.shift()
            item?.frame?.close?.()
        }
    }
}
