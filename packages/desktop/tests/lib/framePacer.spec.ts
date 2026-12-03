import { normalizeFramePacingMode, RtpPacingScheduler } from '../../lib/framePacer'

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

    it('shifts schedule forward on late frames, detects hiccup backlog, and computes metrics', () => {
        const scheduler = new RtpPacingScheduler('auto')
        const t0 = scheduler.recordArrival(90000, 100)
        scheduler.recordPresented(t0, 100)

        const t1 = scheduler.recordArrival(91500, 116.67)
        // Late presentation at +30ms shifts future schedule instead of fast-forwarding
        scheduler.shiftForLateFrame(t1 + 30, t1)
        scheduler.recordPresented(t1 + 30, 116.67)

        const t2 = scheduler.recordArrival(93000, 133.33)
        expect(t2 - t1).toBeGreaterThan(30)

        expect(scheduler.shouldDropBacklog(3, 500, 350)).toBe(true) // 150ms > 100ms auto hiccup
        expect(scheduler.shouldDropBacklog(1, 500, 350)).toBe(false)
        scheduler.recordSkipped(1)

        const metrics = scheduler.getMetrics()
        expect(metrics.mode).toBe('auto')
        expect(metrics.skippedFrames).toBe(1)
        expect(metrics.onScreenFps).toBeGreaterThan(0)
        expect(metrics.maxGapMs).toBeGreaterThan(0)
    })
})
