import startStallWatchdog from '../../renderer/lib/stallWatchdog'
import { flushMicrotasks } from './testhelper'

describe('startStallWatchdog', () => {
    beforeEach(() => {
        jest.useFakeTimers({ doNotFake: ['queueMicrotask'] })
    })

    afterEach(() => {
        jest.clearAllTimers()
        jest.useRealTimers()
        jest.restoreAllMocks()
    })

    it('requests a keyframe when framesDecoded stalls >= 250ms while bytes arrive, and respects cooldown', async () => {
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {})
        const requestKeyframeRequest = jest.fn()
        let framesDecoded = 10
        let bytesReceived = 1000

        const xPlayer = {
            _webrtcClient: {
                connectionState: 'connected',
                getStats: jest.fn(async () => [
                    { type: 'inbound-rtp', kind: 'video', framesDecoded, bytesReceived },
                ]),
            },
            getChannelProcessor: jest.fn(() => ({ requestKeyframeRequest })),
        }

        const onKeyframeRequested = jest.fn()
        const stop = startStallWatchdog(xPlayer, { onKeyframeRequested })

        // First tick: initial decoded=10 -> records progress
        jest.advanceTimersByTime(100)
        await flushMicrotasks()
        expect(requestKeyframeRequest).not.toHaveBeenCalled()

        // Normal progress: decoded increases -> no request
        framesDecoded = 16
        bytesReceived = 2000
        jest.advanceTimersByTime(100)
        await flushMicrotasks()
        expect(requestKeyframeRequest).not.toHaveBeenCalled()

        // Stall: decoded stays 16 while bytesReceived rises for 300ms
        bytesReceived = 3000
        jest.advanceTimersByTime(100)
        await flushMicrotasks()
        bytesReceived = 4000
        jest.advanceTimersByTime(100)
        await flushMicrotasks()
        bytesReceived = 5000
        jest.advanceTimersByTime(100)
        await flushMicrotasks()

        expect(requestKeyframeRequest).toHaveBeenCalledTimes(1)
        expect(onKeyframeRequested).toHaveBeenCalledTimes(1)

        // Within 1000ms cooldown -> does not fire again even as packets arrive
        for (let i = 0; i < 5; i++) {
            bytesReceived += 1000
            jest.advanceTimersByTime(100)
            await flushMicrotasks()
        }
        expect(requestKeyframeRequest).toHaveBeenCalledTimes(1)

        // After cooldown -> fires again if still stalled while packets arrive
        for (let i = 0; i < 6; i++) {
            bytesReceived += 1000
            jest.advanceTimersByTime(100)
            await flushMicrotasks()
        }
        expect(requestKeyframeRequest).toHaveBeenCalledTimes(2)

        stop()
        expect(jest.getTimerCount()).toBe(0)
        warnSpy.mockRestore()
    })

    it('skips polling when document is hidden and cleans up timer on stop()', async () => {
        let visible = false

        const getStats = jest.fn(async () => [])
        const xPlayer = {
            _webrtcClient: { connectionState: 'connected', getStats },
            getChannelProcessor: jest.fn(),
        }

        const stop = startStallWatchdog(xPlayer, { isVisible: () => visible })
        jest.advanceTimersByTime(300)
        await flushMicrotasks()
        expect(getStats).not.toHaveBeenCalled()

        visible = true
        jest.advanceTimersByTime(100)
        await flushMicrotasks()
        expect(getStats).toHaveBeenCalledTimes(1)

        stop()
        expect(jest.getTimerCount()).toBe(0)
    })
})
