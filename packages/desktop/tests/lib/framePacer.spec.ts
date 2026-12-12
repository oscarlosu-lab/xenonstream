import { FramePacingMode, normalizeFramePacingMode, RtpPacingScheduler, VideoFramePacer } from '../../lib/framePacer'

describe('framePacer RTP scheduler', () => {
    it('normalizes pacing modes and defaults to off', () => {
        expect(normalizeFramePacingMode('auto')).toBe('auto')
        expect(normalizeFramePacingMode('smooth')).toBe('smooth')
        expect(normalizeFramePacingMode('off')).toBe('off')
        expect(normalizeFramePacingMode('invalid')).toBe('off')
        expect(normalizeFramePacingMode(undefined)).toBe('off')
    })

    it('maps 90 kHz RTP timestamps including 32-bit wrap-around and caps auto vs smooth delay', () => {
        const auto = new RtpPacingScheduler('auto')
        const smooth = new RtpPacingScheduler('smooth')

        // Start near uint32 wrap-around (1500 ticks = 16.6667 ms per frame)
        const baseRtp = 0xfffffff0
        const s0 = auto.recordArrival(baseRtp, 1000)
        const s1 = auto.recordArrival((baseRtp + 1500) >>> 0, 1016.67)
        expect(s1 - s0).toBeCloseTo(16.667, 1)

        // Burst jitter of 60ms: auto caps at 40ms, smooth allows up to 100ms
        for (let i = 2; i < 25; i++) {
            const jitter = i % 2 === 0 ? 60 : 0
            auto.recordArrival((baseRtp + i * 1500) >>> 0, 1000 + i * 16.67 + jitter)
            smooth.recordArrival((baseRtp + i * 1500) >>> 0, 1000 + i * 16.67 + jitter)
        }

        const autoScheduled = auto.recordArrival((baseRtp + 25 * 1500) >>> 0, 1000 + 25 * 16.67)
        const smoothScheduled = smooth.recordArrival((baseRtp + 25 * 1500) >>> 0, 1000 + 25 * 16.67)
        expect(autoScheduled - (1000 + 25 * 16.67)).toBeLessThanOrEqual(40.1)
        expect(smoothScheduled - (1000 + 25 * 16.67)).toBeGreaterThan(40)
        expect(smoothScheduled - (1000 + 25 * 16.67)).toBeLessThanOrEqual(100.1)
    })

    it('keeps the schedule fixed after a late frame and computes metrics', () => {
        const scheduler = new RtpPacingScheduler('auto')
        const t0 = scheduler.recordArrival(90000, 100)
        scheduler.recordPresented(t0, 100)
        const t1 = scheduler.recordArrival(91500, 116.67)
        scheduler.recordPresented(t1 + 30, 116.67)
        const t2 = scheduler.recordArrival(93000, 133.33)
        expect(t2 - t1).toBeCloseTo(16.67, 0)

        scheduler.recordSkipped(1)
        const metrics = scheduler.getMetrics()
        expect(metrics.mode).toBe('auto')
        expect(metrics.skippedFrames).toBe(1)
        expect(metrics.onScreenFps).toBeGreaterThan(0)
        expect(metrics.maxGapMs).toBeGreaterThan(0)
    })

    it('picks the newest due frame, with slack around the due time', () => {
        const scheduler = new RtpPacingScheduler('off')
        scheduler.recordArrival(0, 1000)
        const queue = [0, 16.67, 33.33]

        expect(scheduler.pickDueIndex([], 1000)).toBe(-1)
        expect(scheduler.pickDueIndex(queue, 995)).toBe(-1)
        expect(scheduler.pickDueIndex(queue, 997)).toBe(0)
        expect(scheduler.pickDueIndex(queue, 1017)).toBe(0)
        expect(scheduler.pickDueIndex(queue, 1021)).toBe(1)
        expect(scheduler.pickDueIndex(queue, 1100)).toBe(2)
    })

    it('restarts the clock when the RTP timeline jumps in either direction', () => {
        for (const jump of [90_000 * 20, -90_000 * 20]) {
            const scheduler = new RtpPacingScheduler('smooth')
            const base = 90_000 * 100
            scheduler.recordArrival(base, 1000)
            scheduler.recordArrival(base + 1500, 1016.67)
            const due = scheduler.recordArrival(base + jump, 1033.33)
            expect(due - 1033.33).toBeGreaterThanOrEqual(0)
            expect(due - 1033.33).toBeLessThanOrEqual(100)
            // Media positions stay ordered, so frames queued before the jump cannot block the queue
            expect(scheduler.getMediaMs()).toBeGreaterThan(16)
            expect(scheduler.getMediaMs()).toBeLessThan(50)
        }
    })

    it('applies the lower delay cap at once when switching from smooth to auto', () => {
        const scheduler = new RtpPacingScheduler('smooth')
        for (let i = 0; i < 100; i++) {
            scheduler.recordArrival(i * 1500, i * 16.667 + (i % 2) * 90)
        }
        expect(scheduler.dueAt(0)).toBeGreaterThan(80)
        scheduler.setMode('auto')
        expect(scheduler.dueAt(0)).toBeLessThanOrEqual(40.1)
    })
})

describe('VideoFramePacer', () => {
    const FRAME_MS = 1000 / 60
    const scope = globalThis as any
    const original = {
        processor: scope.MediaStreamTrackProcessor,
        raf: scope.requestAnimationFrame,
        caf: scope.cancelAnimationFrame,
    }
    let nowMs = 0

    beforeEach(() => {
        nowMs = 0
        jest.spyOn(performance, 'now').mockImplementation(() => nowMs)
    })

    afterEach(() => {
        jest.restoreAllMocks()
        scope.MediaStreamTrackProcessor = original.processor
        scope.requestAnimationFrame = original.raf
        scope.cancelAnimationFrame = original.caf
    })

    // Feeds frames through the real read loop and drives rAF at the given rate.
    async function play(mode: FramePacingMode, displayHz: number, arrivals: number[]) {
        let deliver: ((result: any) => void) | undefined
        let onFrame: (() => void) | null = null
        let closed = 0
        scope.MediaStreamTrackProcessor = class {
            readable = {
                getReader: () => ({
                    read: () => new Promise((resolve) => { deliver = resolve }),
                    cancel: () => Promise.resolve(),
                }),
            }
        }
        scope.requestAnimationFrame = (cb: () => void) => { onFrame = cb; return 1 }
        scope.cancelAnimationFrame = () => { onFrame = null }

        const track = { clone: () => ({ stop: () => undefined }) }
        const video = { srcObject: { getVideoTracks: () => [track] } } as unknown as HTMLVideoElement
        const shown: Array<{ index: number, latency: number }> = []
        const pacer = new VideoFramePacer(video, mode, (frame) => {
            shown.push({ index: frame.index, latency: nowMs - arrivals[frame.index] })
        })

        let next = 0
        const end = arrivals[arrivals.length - 1] + 200
        for (let tick = 0; tick < end; tick += 1000 / displayHz) {
            while (next < arrivals.length && arrivals[next] <= tick) {
                nowMs = arrivals[next]
                const index = next++
                deliver?.({
                    done: false,
                    value: {
                        index,
                        displayWidth: 1920,
                        displayHeight: 1080,
                        metadata: () => ({ rtpTimestamp: Math.round(index * 1500) }),
                        close: () => { closed++ },
                    },
                })
                await Promise.resolve()
                await Promise.resolve()
            }
            nowMs = tick
            const run = onFrame as (() => void) | null
            onFrame = null
            run?.()
        }
        pacer.destroy()
        return { shown, closed }
    }

    // Deterministic network: up to 8 ms of jitter and an optional 60 ms stall every 5 s.
    function network(frames: number, stalls: boolean): number[] {
        let seed = 7
        let last = 0
        return Array.from({ length: frames }, (_, i) => {
            seed = (seed * 1664525 + 1013904223) >>> 0
            const stall = stalls && i % 300 === 299 ? 60 : 0
            last = Math.max(last + 0.1, i * FRAME_MS + 20 + (seed / 2 ** 32) * 8 + stall)
            return last
        })
    }

    it.each([
        ['auto', 60, false, 30],
        ['auto', 60, true, 40],
        ['auto', 59.94, true, 40],
        ['auto', 144, true, 40],
        ['smooth', 60, false, 30],
        ['smooth', 60, true, 100],
        ['smooth', 144, true, 100],
    ] as Array<[FramePacingMode, number, boolean, number]>)(
        '%s at %s Hz (stalls: %s) keeps showing frames without building up latency',
        async (mode, displayHz, stalls, maxLatencyMs) => {
            const arrivals = network(1800, stalls)
            const { shown, closed } = await play(mode, displayHz, arrivals)

            expect(shown.length).toBeGreaterThan(arrivals.length * 0.97)
            expect(closed).toBe(arrivals.length)
            expect(shown.every((item, i) => i === 0 || item.index > shown[i - 1].index)).toBe(true)
            expect(Math.max(...shown.map((item) => item.latency))).toBeLessThanOrEqual(maxLatencyMs)
        },
    )
})
