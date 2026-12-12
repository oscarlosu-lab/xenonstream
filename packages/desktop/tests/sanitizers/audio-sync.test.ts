import { audioSyncFieldTrials } from '../../main/helpers/audioSync'
import { computeAudioDelay } from '../../renderer/lib/streamStats'

const report = (...entries: object[]) => new Map(entries.map((entry, i) => [String(i), entry])) as unknown as RTCStatsReport
const audio = (jitterBufferDelay: number, jitterBufferEmittedCount: number, id = 'A') => ({ type: 'inbound-rtp', kind: 'audio', id, jitterBufferDelay, jitterBufferEmittedCount })

describe('audioSyncFieldTrials', () => {
    test('leaves the engine alone unless the option is on', () => {
        for (const settings of [undefined, null, {}, { audio_sync_priority: false }, { audio_sync_priority: 'true' }]) {
            expect(audioSyncFieldTrials(settings)).toBeUndefined()
        }
    })

    test('gives name/value/ pairs, the only format the engine accepts', () => {
        expect(audioSyncFieldTrials({ audio_sync_priority: true })).toMatch(/^(WebRTC-[A-Za-z-]+\/[^/]+\/){2}$/)
    })
})

describe('computeAudioDelay', () => {
    test('uses the change between two readings, not the average since the start', () => {
        const first = computeAudioDelay(report({ type: 'inbound-rtp', kind: 'video', id: 'V', jitterBufferDelay: 9, jitterBufferEmittedCount: 9 }, audio(48, 48000)))
        expect(first.delayMs).toBeNull()
        const second = computeAudioDelay(report(audio(48 + 0.25 * 48000, 96000)), first.sample)
        expect(second.delayMs).toBeCloseTo(250)
    })

    test('has no value without audio, on a new track or while nothing plays', () => {
        const { sample } = computeAudioDelay(report(audio(10, 1000)))
        expect(computeAudioDelay(report(), sample)).toEqual({ delayMs: null, sample: undefined })
        expect(computeAudioDelay(report(audio(20, 2000, 'B')), sample).delayMs).toBeNull()
        expect(computeAudioDelay(report(audio(10, 1000)), sample).delayMs).toBeNull()
    })
})
