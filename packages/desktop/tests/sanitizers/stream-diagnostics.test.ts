import {
    createStartupAudioProbe,
    extractInputChannelSample,
    formatInputChannelTiming,
    formatStartupAudioSummary,
    recordStartupAudioSample,
} from '../../shared/streamDiagnostics'

describe('streamDiagnostics passive telemetry helpers', () => {
    it('tracks startup audio jitter-buffer interval delay, peak, and max jump', () => {
        const probe = createStartupAudioProbe(1000)
        expect(formatStartupAudioSummary(probe)).toBe('audio-startup-probe samples=0')

        // Baseline reading establishes counters without emitting a sample
        expect(recordStartupAudioSample(probe, 1.0, 100)).toBeNull()
        // Zero emitted delta is ignored safely
        expect(recordStartupAudioSample(probe, 1.2, 100)).toBeNull()
        // +0.8s over 10 emitted = 80ms
        expect(recordStartupAudioSample(probe, 2.0, 110)).toBe(80)
        // +0.3s over 10 emitted = 30ms (jump = 50ms)
        expect(recordStartupAudioSample(probe, 2.3, 120)).toBe(30)
        // +0.45s over 10 emitted = 45ms (jump = 15ms)
        expect(recordStartupAudioSample(probe, 2.75, 130)).toBe(45)

        expect(probe.sampleCount).toBe(3)
        expect(probe.peakMs).toBe(80)
        expect(probe.lastMs).toBe(45)
        expect(probe.maxJumpMs).toBe(50)
        expect(formatStartupAudioSummary(probe)).toBe('audio-startup-probe samples=3 peak=80ms final=45ms maxJump=50ms')
    })

    it('extracts input data channel stats and computes message cadence safely across reconnects', () => {
        const stats1 = new Map<string, any>([
            ['dc-video', { type: 'data-channel', id: 'dc-video', label: 'control', state: 'open', messagesSent: 4, bytesSent: 40 }],
            ['dc-in-1', { type: 'data-channel', id: 'dc-in-1', label: 'Input', state: 'open', messagesSent: 100, bytesSent: 4000, timestamp: 10_000 }],
        ]) as unknown as RTCStatsReport

        const first = extractInputChannelSample(stats1, 9999)
        expect(first).toEqual({
            id: 'dc-in-1',
            state: 'open',
            messagesSent: 100,
            bytesSent: 4000,
            timestampMs: 10_000,
        })
        expect(formatInputChannelTiming(first!)).toBe('[stream-path] input channel state=open msgs=100 bytes=4000')

        const stats2 = new Map<string, any>([
            ['dc-in-1', { type: 'data-channel', id: 'dc-in-1', label: 'input', state: 'open', messagesSent: 220, bytesSent: 8800, timestamp: 12_000 }],
        ]) as unknown as RTCStatsReport
        const second = extractInputChannelSample(stats2)
        expect(formatInputChannelTiming(second!, first!)).toBe('[stream-path] input channel state=open msgs=220 bytes=8800 rate=60.0/s')

        // Same channel id reused across reconnect with lower counter omits rate rather than printing 0.0/s
        const reconnected = { id: 'dc-in-1', state: 'open', messagesSent: 5, bytesSent: 200, timestampMs: 13_000 }
        expect(formatInputChannelTiming(reconnected, second!)).toBe('[stream-path] input channel state=open msgs=5 bytes=200')
    })
})
