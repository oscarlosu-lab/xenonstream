jest.mock('electron', () => ({ __esModule: true, default: { app: { isReady: () => true, isPackaged: false, getPath: () => '' } } }))
jest.mock('electron-store', () => ({ __esModule: true, default: jest.fn(() => ({ get: jest.fn(), set: jest.fn(), delete: jest.fn() })) }))

import {
    addPlaySpan,
    CLOUD_USAGE_KEEP_MONTHS,
    CLOUD_USAGE_MAX_LIMIT_HOURS,
    CLOUD_USAGE_MAX_SPAN_MS,
    CLOUD_USAGE_TICK_MS,
    cloudUsageStatus,
    emptyLedger,
    monthKey,
    normalizeLedger,
    normalizeLimitHours,
    splitHoursMinutes,
    usedSecondsThisMonth,
} from '../../shared/cloudUsage'

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime()

describe('cloud usage ledger', () => {
    test('month key uses the local calendar month', () => {
        expect(monthKey(at(2026, 12, 11))).toBe('2026-12')
        expect(monthKey(at(2027, 1, 1, 0, 0))).toBe('2027-01')
    })

    test('stored value is cleaned', () => {
        expect(normalizeLedger(undefined)).toEqual(emptyLedger())
        expect(normalizeLedger('x')).toEqual(emptyLedger())
        expect(normalizeLedger({ months: [] })).toEqual(emptyLedger())
        expect(normalizeLedger({ months: { '2026-12': 60, '2026-13': 5, 'abc': 5, '2026-11': -3, '2026-10': NaN, '2026-09': '7' } }))
            .toEqual({ version: 1, months: { '2026-12': 60 } })
    })

    test('adds a span to its month and does not change the input', () => {
        const before = { version: 1, months: { '2026-12': 100 } }
        const after = addPlaySpan(before, at(2026, 12, 11, 20, 0), at(2026, 12, 11, 20, 30))
        expect(after.months['2026-12']).toBe(100 + 1800)
        expect(before.months['2026-12']).toBe(100)
        expect(usedSecondsThisMonth(after, at(2026, 12, 20))).toBe(1900)
        expect(usedSecondsThisMonth(after, at(2027, 1, 2))).toBe(0)
    })

    test('a span across the end of the month is split', () => {
        const ledger = addPlaySpan(undefined, at(2026, 12, 31, 23, 30), at(2027, 1, 1, 0, 45))
        expect(ledger.months['2026-12']).toBe(30 * 60)
        expect(ledger.months['2027-01']).toBe(45 * 60)
    })

    test('invalid, reversed and implausible spans are ignored', () => {
        const start = at(2026, 12, 11)
        expect(addPlaySpan(undefined, start, start)).toEqual(emptyLedger())
        expect(addPlaySpan(undefined, start, start - 1000)).toEqual(emptyLedger())
        expect(addPlaySpan(undefined, NaN, start)).toEqual(emptyLedger())
        expect(addPlaySpan(undefined, start, start + CLOUD_USAGE_MAX_SPAN_MS + 1)).toEqual(emptyLedger())
        expect(addPlaySpan(undefined, start, start + CLOUD_USAGE_MAX_SPAN_MS).months['2026-12']).toBe(CLOUD_USAGE_MAX_SPAN_MS / 1000)
    })

    test('keeps only the newest months', () => {
        let ledger: unknown = undefined
        for (let i = 0; i < CLOUD_USAGE_KEEP_MONTHS + 3; i++) {
            const start = at(2025, 1 + i, 10)
            ledger = addPlaySpan(ledger, start, start + 60_000)
        }
        const keys = Object.keys(normalizeLedger(ledger).months).sort()
        expect(keys).toHaveLength(CLOUD_USAGE_KEEP_MONTHS)
        expect(keys[0]).toBe('2025-04')
        expect(keys[keys.length - 1]).toBe('2026-04')
    })
})

describe('cloud usage limit', () => {
    test('limit from settings is cleaned', () => {
        expect(normalizeLimitHours(undefined)).toBe(0)
        expect(normalizeLimitHours(-5)).toBe(0)
        expect(normalizeLimitHours('50')).toBe(50)
        expect(normalizeLimitHours(10.4)).toBe(10)
        expect(normalizeLimitHours(99999)).toBe(CLOUD_USAGE_MAX_LIMIT_HOURS)
    })

    test('levels: none without limit, warn from 80 %, over at the limit', () => {
        expect(cloudUsageStatus(3600, 0)).toEqual({ usedSeconds: 3600, limitSeconds: 0, remainingSeconds: null, level: 'none' })
        expect(cloudUsageStatus(7 * 3600, 10).level).toBe('ok')
        expect(cloudUsageStatus(8 * 3600, 10).level).toBe('warn')
        expect(cloudUsageStatus(10 * 3600, 10)).toEqual({ usedSeconds: 36000, limitSeconds: 36000, remainingSeconds: 0, level: 'over' })
        expect(cloudUsageStatus(12 * 3600, 10).remainingSeconds).toBe(0)
        expect(cloudUsageStatus(NaN, 10).usedSeconds).toBe(0)
    })

    test('hours and minutes round down', () => {
        expect(splitHoursMinutes(0)).toEqual({ hours: 0, minutes: 0 })
        expect(splitHoursMinutes(59)).toEqual({ hours: 0, minutes: 0 })
        expect(splitHoursMinutes(3 * 3600 + 12 * 60 + 59)).toEqual({ hours: 3, minutes: 12 })
        expect(splitHoursMinutes(-1)).toEqual({ hours: 0, minutes: 0 })
    })
})

describe('cloud play time while streaming', () => {
    beforeEach(() => jest.useFakeTimers())
    afterEach(() => jest.useRealTimers())

    test('reports every tick and once more when it stops, never twice', () => {
        const { startCloudPlaytime } = require('../../renderer/lib/cloudPlaytime')
        let clock = 1_000_000
        const spans: Array<[number, number]> = []
        const stop = startCloudPlaytime((a: number, b: number) => spans.push([a, b]), () => clock)

        clock += CLOUD_USAGE_TICK_MS
        jest.advanceTimersByTime(CLOUD_USAGE_TICK_MS)
        clock += 15_000
        stop()
        stop()
        clock += CLOUD_USAGE_TICK_MS
        jest.advanceTimersByTime(CLOUD_USAGE_TICK_MS * 3)

        expect(spans).toEqual([[1_000_000, 1_060_000], [1_060_000, 1_075_000]])
        expect(jest.getTimerCount()).toBe(0)
    })

    test('time while the device sleeps is not counted', () => {
        const { startCloudPlaytime } = require('../../renderer/lib/cloudPlaytime')
        let clock = 0
        const spans: Array<[number, number]> = []
        const stop = startCloudPlaytime((a: number, b: number) => spans.push([a, b]), () => clock)
        clock += 3 * 60 * 60_000
        jest.advanceTimersByTime(CLOUD_USAGE_TICK_MS)
        stop()
        expect(spans).toEqual([[0, CLOUD_USAGE_TICK_MS * 2]])
    })

    test('the main process stores reported spans and clips long or future reports', async () => {
        const IpcxCloud = require('../../main/ipc/xcloud').default
        const data: Record<string, unknown> = {}
        const app: any = { log: jest.fn(), _store: { get: (k: string) => data[k], set: (k: string, v: unknown) => { data[k] = v } } }
        const ipc = new IpcxCloud(app)
        const now = Date.now()

        await ipc.addCloudPlaytime({ startedAt: now - 30 * 60_000, endedAt: now })
        await ipc.addCloudPlaytime({ startedAt: 'x', endedAt: now })
        const future = await ipc.addCloudPlaytime({ startedAt: now, endedAt: now + 60 * 60_000 })
        // The 30 min report is clipped to two ticks; the future one to the 5 s grace.
        expect(future.usedSeconds).toBeGreaterThanOrEqual(2 * CLOUD_USAGE_TICK_MS / 1000)
        expect(future.usedSeconds).toBeLessThanOrEqual(2 * CLOUD_USAGE_TICK_MS / 1000 + 6)
        expect((await ipc.getCloudUsage()).month).toBe(monthKey(Date.now()))

        ipc.destroy()
        expect(jest.getTimerCount()).toBe(0)
    })
})
