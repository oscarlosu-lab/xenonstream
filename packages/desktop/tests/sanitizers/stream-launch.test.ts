jest.mock('electron', () => ({ app: { isPackaged: false, getPath: jest.fn(() => '') } }))
jest.mock('electron-store', () => ({ __esModule: true, default: class { get() { return undefined } set() {} } }))
jest.mock('../../main/helpers/streamPerformance', () => ({ acquireStreamPerformance: jest.fn(), releaseStreamPerformance: jest.fn() }))

import {
    addLaunchMark,
    decideIceSend,
    EARLY_ICE_BACKOFF_MS,
    exchangeRetryDelayMs,
    extractQueueInfo,
    FAST_STATE_POLL_MS,
    formatLaunchSummary,
    hasUsableIceSet,
    medianMs,
    mergeLaunchMarks,
    nextStatePollDelayMs,
    shouldUseEarlyIce,
    SLOW_STATE_POLL_MS,
    summarizeLaunch,
} from '../../shared/streamLaunch'
import StreamManager from '../../main/helpers/streammanager'
import { waitForIceToSend } from '../../renderer/lib/streamPath'

const HOST = 'candidate:1 1 udp 2122260223 10.0.0.5 50000 typ host generation 0'
const SRFLX = 'candidate:2 1 udp 1686052607 203.0.113.7 50000 typ srflx raddr 10.0.0.5 rport 50000 generation 0'
const TCP_HOST = 'candidate:3 1 tcp 1518280447 10.0.0.5 9 typ host tcptype active generation 0'

async function flushMicrotasks() {
    for (let i = 0; i < 10; i++) {
        await Promise.resolve()
    }
}

describe('launch timeline', () => {
    test('keeps the first mark of each name and summarizes deltas', () => {
        const marks = []
        expect(addLaunchMark(marks, 'click', 1000)).toBe(true)
        expect(addLaunchMark(marks, 'click', 1500)).toBe(false)
        addLaunchMark(marks, 'started', 4000)
        addLaunchMark(marks, 'first-frame', 6500)

        const summary = summarizeLaunch(marks)
        expect(summary.totalMs).toBe(5500)
        expect(summary.steps.map((step) => [step.name, step.sinceStartMs, step.deltaMs])).toEqual([
            ['click', 0, 0],
            ['started', 3000, 3000],
            ['first-frame', 5500, 2500],
        ])
        expect(formatLaunchSummary(summary)).toBe('click=+0 started=+3000 first-frame=+5500 (total 5500ms)')
        expect(formatLaunchSummary(null)).toBe('(no marks)')
    })

    test('merges main and renderer marks by earliest time and ignores junk', () => {
        const merged = mergeLaunchMarks(
            [{ name: 'click', at: 100 }, { name: 'started', at: 900 }],
            [{ name: 'play-request', at: 120 }, { name: 'started', at: 800 }, { name: 'bad', at: NaN }, null as any],
            undefined,
        )
        expect(merged).toEqual([
            { name: 'click', at: 100 },
            { name: 'play-request', at: 120 },
            { name: 'started', at: 800 },
        ])
    })

    test('median of launches', () => {
        expect(medianMs([5, 1, 3])).toBe(3)
        expect(medianMs([4, 1, 3, 2])).toBe(2.5)
        expect(medianMs([])).toBeNull()
    })
})

describe('state polling cadence', () => {
    test('polls fast early and while provisioning, never fast in the queue', () => {
        expect(nextStatePollDelayMs(undefined, 0)).toBe(FAST_STATE_POLL_MS)
        expect(nextStatePollDelayMs('Provisioning', 9_000)).toBe(FAST_STATE_POLL_MS)
        expect(nextStatePollDelayMs('Provisioning', 30_000)).toBe(FAST_STATE_POLL_MS)
        expect(nextStatePollDelayMs('ReadyToConnect', 20_000)).toBe(FAST_STATE_POLL_MS)
        expect(nextStatePollDelayMs('Provisioning', 60_000)).toBe(SLOW_STATE_POLL_MS)
        expect(nextStatePollDelayMs(undefined, 20_000)).toBe(SLOW_STATE_POLL_MS)
        expect(nextStatePollDelayMs('WaitingForResources', 0)).toBe(SLOW_STATE_POLL_MS)
        expect(nextStatePollDelayMs('WaitingForResources', 5_000)).toBe(SLOW_STATE_POLL_MS)
    })

    test('204 exchange retries start fast then back off to the old delay', () => {
        expect([0, 1, 2, 3, 4, 10].map(exchangeRetryDelayMs)).toEqual([250, 250, 250, 250, 750, 750])
    })
})

describe('ICE send decision', () => {
    test('a UDP host + srflx pair is a usable set; TCP does not count', () => {
        expect(hasUsableIceSet([HOST, SRFLX])).toBe(true)
        expect(hasUsableIceSet([HOST])).toBe(false)
        expect(hasUsableIceSet([TCP_HOST, SRFLX])).toBe(false)
    })

    test('early mode sends on a usable set or after the deadline with a UDP candidate', () => {
        expect(decideIceSend({ candidates: [HOST], gatheringComplete: false, elapsedMs: 200, allowEarly: true })).toEqual({ send: false })
        expect(decideIceSend({ candidates: [HOST, SRFLX], gatheringComplete: false, elapsedMs: 200, allowEarly: true }))
            .toEqual({ send: true, reason: 'usable-set', early: true })
        expect(decideIceSend({ candidates: [HOST], gatheringComplete: false, elapsedMs: 1500, allowEarly: true }))
            .toEqual({ send: true, reason: 'early-deadline', early: true })
        expect(decideIceSend({ candidates: [TCP_HOST], gatheringComplete: false, elapsedMs: 2000, allowEarly: true })).toEqual({ send: false })
        expect(decideIceSend({ candidates: [], gatheringComplete: false, elapsedMs: 4000, allowEarly: true }))
            .toEqual({ send: true, reason: 'timeout', early: false })
    })

    test('full mode keeps the old behaviour: complete gathering or 4000 ms', () => {
        expect(decideIceSend({ candidates: [HOST, SRFLX], gatheringComplete: false, elapsedMs: 3000, allowEarly: false })).toEqual({ send: false })
        expect(decideIceSend({ candidates: [HOST], gatheringComplete: true, elapsedMs: 10, allowEarly: false }))
            .toEqual({ send: true, reason: 'complete', early: false })
        expect(decideIceSend({ candidates: [HOST], gatheringComplete: false, elapsedMs: 4000, allowEarly: false }))
            .toEqual({ send: true, reason: 'timeout', early: false })
    })

    test('an early-ICE failure disables early sending for the back-off period', () => {
        const now = 10 * EARLY_ICE_BACKOFF_MS
        expect(shouldUseEarlyIce(null, now)).toBe(true)
        expect(shouldUseEarlyIce(now - 1000, now)).toBe(false)
        expect(shouldUseEarlyIce(now - EARLY_ICE_BACKOFF_MS, now)).toBe(true)
        expect(shouldUseEarlyIce(now + 60_000, now)).toBe(true)
        expect(shouldUseEarlyIce(NaN, now)).toBe(true)
    })
})

describe('queue info', () => {
    test('reads wait time and a queue position only when present', () => {
        expect(extractQueueInfo({ estimatedTotalWaitTimeInSeconds: 95 })).toEqual({ waitSeconds: 95, position: null })
        expect(extractQueueInfo({ estimatedTotalWaitTimeInSeconds: 30 }, { queuePosition: 12 })).toEqual({ waitSeconds: 30, position: 12 })
        expect(extractQueueInfo({ positionInQueue: '4' })).toEqual({ waitSeconds: null, position: 4 })
        expect(extractQueueInfo({ queuePosition: 0, estimatedTotalWaitTimeInSeconds: -1 }, null, 'x')).toEqual({ waitSeconds: null, position: null })
    })
})

describe('waitForIceToSend', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        jest.spyOn(console, 'log').mockImplementation(() => {})
    })
    afterEach(() => {
        jest.useRealTimers()
        jest.restoreAllMocks()
    })

    function fakePeer() {
        const listeners: Record<string, Set<() => void>> = {}
        return {
            iceGatheringState: 'gathering',
            addEventListener: jest.fn((type: string, fn: () => void) => {
                (listeners[type] ??= new Set()).add(fn)
            }),
            removeEventListener: jest.fn((type: string, fn: () => void) => {
                listeners[type]?.delete(fn)
            }),
            emit(type: string) {
                listeners[type]?.forEach((fn) => fn())
            },
            count() {
                return Object.values(listeners).reduce((sum, set) => sum + set.size, 0)
            },
        }
    }

    test('sends as soon as host + srflx exist and removes its listeners', async () => {
        const peer = fakePeer()
        const gathered: any[] = [{ candidate: HOST, sdpMid: '0', sdpMLineIndex: 0 }]
        const promise = waitForIceToSend(peer as any, () => gathered, Date.now(), true)
        jest.advanceTimersByTime(300)
        gathered.push({ candidate: SRFLX, sdpMid: '0', sdpMLineIndex: 0 })
        peer.emit('icecandidate')
        const result = await promise
        expect(result.reason).toBe('usable-set')
        expect(result.early).toBe(true)
        expect(result.candidates).toHaveLength(2)
        expect(peer.count()).toBe(0)
        expect(jest.getTimerCount()).toBe(0)
    })

    test('full-gathering mode waits for completion', async () => {
        const peer = fakePeer()
        const gathered: any[] = [{ candidate: HOST }, { candidate: SRFLX }]
        let settled = false
        const promise = waitForIceToSend(peer as any, () => gathered, Date.now(), false).then((result) => {
            settled = true
            return result
        })
        jest.advanceTimersByTime(2000)
        await flushMicrotasks()
        expect(settled).toBe(false)
        peer.iceGatheringState = 'complete'
        peer.emit('icegatheringstatechange')
        const result = await promise
        expect(result).toMatchObject({ reason: 'complete', early: false })
        expect(jest.getTimerCount()).toBe(0)
    })

    test('cancellation resolves and cleans up', async () => {
        const peer = fakePeer()
        const signal = { cancelled: false }
        const promise = waitForIceToSend(peer as any, () => [], Date.now(), true, signal)
        signal.cancelled = true
        jest.advanceTimersByTime(100)
        await expect(promise).resolves.toMatchObject({ reason: 'cancelled' })
        expect(peer.count()).toBe(0)
        expect(jest.getTimerCount()).toBe(0)
    })
})

describe('StreamManager launch path', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        jest.spyOn(console, 'log').mockImplementation(() => {})
    })
    afterEach(() => {
        jest.useRealTimers()
        jest.restoreAllMocks()
    })

    test('polls state every 250 ms, records marks and pushes started without renderer polling', async () => {
        const getStreamState = jest.fn()
            .mockResolvedValueOnce({ state: 'Provisioning' })
            .mockResolvedValueOnce({ state: 'Provisioning' })
            .mockResolvedValueOnce({ state: 'Provisioned' })
        const mockApp: any = {
            log: jest.fn(),
            _xCloudApi: {
                startStream: jest.fn(() => Promise.resolve({ sessionPath: 'v5/sessions/cloud/fast1' })),
                getStreamState,
            },
        }
        const manager = new StreamManager(mockApp)
        const pushed: string[] = []
        manager.setStateListener((session) => pushed.push(session.playerState))

        await manager.startStream('cloud', 'TITLE')
        for (let i = 0; i < 3; i++) {
            jest.advanceTimersByTime(FAST_STATE_POLL_MS)
            await flushMicrotasks()
        }

        expect(getStreamState).toHaveBeenCalledTimes(3)
        const session = manager.getSession('fast1')
        expect(session.playerState).toBe('started')
        expect(pushed).toEqual(['started'])
        expect(session.launchMarks.map((mark) => mark.name)).toEqual([
            'play-request', 'session-created', 'state:Provisioning', 'state:Provisioned', 'started',
        ])
        expect(jest.getTimerCount()).toBe(0)
    })

    test('queue polls at 1000 ms, refreshes the wait estimate at most every 30 s and pushes queue info', async () => {
        const getStreamState = jest.fn().mockResolvedValue({ state: 'WaitingForResources' })
        const getWaitingTimes = jest.fn().mockResolvedValue({ estimatedTotalWaitTimeInSeconds: 120 })
        const mockApp: any = {
            log: jest.fn(),
            _xCloudApi: {
                startStream: jest.fn(() => Promise.resolve({ sessionPath: 'v5/sessions/cloud/queue1' })),
                getStreamState,
                getWaitingTimes,
                stopStream: jest.fn(() => Promise.resolve(true)),
            },
        }
        const manager = new StreamManager(mockApp)
        const pushed: any[] = []
        manager.setStateListener((session) => pushed.push({ state: session.playerState, queue: session.queue }))

        await manager.startStream('cloud', 'TITLE')
        jest.advanceTimersByTime(FAST_STATE_POLL_MS)
        await flushMicrotasks()
        expect(pushed).toEqual([{ state: 'queued', queue: { waitSeconds: 120, position: null } }])

        // Queued: the next poll is 1000 ms away, not 250 ms.
        jest.advanceTimersByTime(FAST_STATE_POLL_MS)
        await flushMicrotasks()
        expect(getStreamState).toHaveBeenCalledTimes(1)
        jest.advanceTimersByTime(SLOW_STATE_POLL_MS)
        await flushMicrotasks()
        expect(getStreamState).toHaveBeenCalledTimes(2)
        expect(getWaitingTimes).toHaveBeenCalledTimes(1)

        for (let i = 0; i < 30; i++) {
            jest.advanceTimersByTime(SLOW_STATE_POLL_MS)
            await flushMicrotasks()
        }
        expect(getWaitingTimes).toHaveBeenCalledTimes(2)

        await manager.stopStream('queue1')
        expect(jest.getTimerCount()).toBe(0)
    })
})
