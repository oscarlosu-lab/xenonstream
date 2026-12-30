jest.mock('electron', () => ({ __esModule: true, default: { app: { isReady: () => true, isPackaged: false, getPath: () => '' } } }))
jest.mock('electron-store', () => ({ __esModule: true, default: jest.fn(() => ({ get: jest.fn(), set: jest.fn(), delete: jest.fn() })) }))

import { deductPlayed, GAME_TIME_TARGET, normalizeReading, remindTimeLeft, secondsLeftAt, sumFiniteTimeBuckets, timeLeftFromMessage } from '../../shared/cloudTimeLeft'

const message = (content: object) => ({ type: 'Message', target: GAME_TIME_TARGET, content: JSON.stringify(content) })

describe('cloud time left', () => {
    test('reads the running timer and nothing else', () => {
        expect(timeLeftFromMessage(message({ NotificationType: 5, SecondsLeft: 49877, IsTimerActive: true }))).toBe(49877)
        expect(timeLeftFromMessage(message({ SecondsLeft: 49877, IsTimerActive: false }))).toBeUndefined()
        expect(timeLeftFromMessage(message({ SecondsLeft: -1, IsTimerActive: true }))).toBeUndefined()
        expect(timeLeftFromMessage(message({ SecondsLeft: '5', IsTimerActive: true }))).toBeUndefined()
        expect(timeLeftFromMessage(message({ SecondsLeft: 1e12, IsTimerActive: true }))).toBeUndefined()
        expect(timeLeftFromMessage({ target: GAME_TIME_TARGET, content: '{broken' })).toBeUndefined()
        expect(timeLeftFromMessage({ target: GAME_TIME_TARGET, content: 'null' })).toBeUndefined()
        expect(timeLeftFromMessage({ target: '/other', content: '{}' })).toBeUndefined()
        expect(timeLeftFromMessage(null)).toBeUndefined()
    })

    test('play time after the reading is taken off once', () => {
        const reading = { seconds: 600, at: 100_000 }
        const first = deductPlayed(reading, 40_000, 160_000)
        expect(first).toEqual({ seconds: 540, at: 160_000 })
        expect(deductPlayed(first, 100_000, 160_000)).toEqual(first)
        expect(deductPlayed(reading, 0, 50_000)).toEqual(reading)
        expect(deductPlayed({ seconds: 5, at: 1 }, 1, 100_000)?.seconds).toBe(0)
        expect(deductPlayed(undefined, 0, 10)).toBeUndefined()
        expect(normalizeReading({ seconds: 5 })).toBeUndefined()
    })

    test('counts down while playing', () => {
        expect(secondsLeftAt({ seconds: 100, at: 1000 }, 31_000)).toBe(70)
        expect(secondsLeftAt({ seconds: 100, at: 1000 }, 999_000)).toBe(0)
        expect(secondsLeftAt({ seconds: 100, at: 1000 }, 0)).toBe(100)
    })

    test('reminds at 10 and 5 minutes and in the last one', () => {
        expect([601, 600, 590, 585, 400, 300, 290, 280, 61, 60, 0].map(remindTimeLeft))
            .toEqual([false, true, true, false, false, true, true, false, false, true, true])
    })

    test('the main process keeps the reading and takes play time off it', async () => {
        const IpcxCloud = require('../../main/ipc/xcloud').default
        const data: Record<string, any> = {}
        const ipc = new IpcxCloud({ log: jest.fn(), _store: { get: (k: string) => data[k], set: (k: string, v: unknown) => { data[k] = v } } })
        expect((await ipc.getCloudUsage()).timeLeft).toBeUndefined()
        expect(await ipc.setCloudTimeLeft({ seconds: 'x' })).toBe(false)
        expect(await ipc.setCloudTimeLeft({ seconds: 3600 })).toBe(true)
        expect((await ipc.getCloudUsage()).timeLeft.seconds).toBe(3600)

        const now = Date.now()
        data['user.cloudtimeleft'] = { seconds: 3600, at: now - 60_000 }
        await ipc.addCloudPlaytime({ startedAt: now - 60_000, endedAt: now })
        expect((await ipc.getCloudUsage()).timeLeft.seconds).toBe(3540)
        ipc.destroy()
    })

    test('sums multiple finite cloud time buckets and returns undefined when any bucket is unlimited', () => {
        expect(sumFiniteTimeBuckets([
            { SecondsLeft: 3600 },
            { remainingSeconds: 1800 },
            { RemainingMinutes: 30 },
            { SecondsLeft: -10 },
            { SecondsLeft: 1e12 },
            null,
        ])).toBe(7200)

        expect(sumFiniteTimeBuckets([{ SecondsLeft: 9999, isUnlimited: true }])).toBeUndefined()
        expect(sumFiniteTimeBuckets([
            { SecondsLeft: 3600, IsUnlimited: false },
            { SecondsLeft: 99999, IsUnlimited: true },
        ])).toBeUndefined()
        expect(sumFiniteTimeBuckets([])).toBeUndefined()

        expect(timeLeftFromMessage(message({
            IsTimerActive: true,
            SecondsLeft: 3600,
            Buckets: [
                { SecondsLeft: 3600, IsUnlimited: false },
                { RemainingSeconds: 7200, IsUnlimited: false },
            ],
        }))).toBe(10800)

        expect(timeLeftFromMessage(message({
            IsTimerActive: true,
            SecondsLeft: 3600,
            Buckets: [
                { SecondsLeft: 3600, IsUnlimited: false },
                { SecondsLeft: 50000, IsUnlimited: true },
            ],
        }))).toBeUndefined()

        // Inactive timer still returns undefined even if buckets are present
        expect(timeLeftFromMessage(message({
            IsTimerActive: false,
            Buckets: [{ SecondsLeft: 3600 }],
        }))).toBeUndefined()

        // Multi-month purchased pack total above 744h is retained cleanly
        const multiMonthSeconds = 900 * 3600
        expect(normalizeReading({ seconds: multiMonthSeconds, at: 1000 })?.seconds).toBe(multiMonthSeconds)
        expect(normalizeReading({ seconds: 1e12, at: 1000 })).toBeUndefined()
    })
})
