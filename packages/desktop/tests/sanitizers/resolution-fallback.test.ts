import {
    RESOLUTION_FALLBACK_DOWNGRADE_MS,
    RESOLUTION_FALLBACK_KEYFRAME_MS,
    RESOLUTION_FALLBACK_RECONNECT_MS,
    RESOLUTION_FALLBACK_TARGET,
    shouldArmResolutionFallback,
    startResolutionFallbackWatch,
} from '../../shared/resolutionFallback'
import { sendResolutionPreference } from '../../renderer/lib/streamresolution'

describe('1440p to 1080p black-screen fallback', () => {
    beforeEach(() => {
        jest.useFakeTimers()
    })

    afterEach(() => {
        jest.useRealTimers()
    })

    test('shouldArmResolutionFallback only arms on 1440p when video is enabled and not yet fallen back', () => {
        expect(shouldArmResolutionFallback(1440, true, false)).toBe(true)
        expect(shouldArmResolutionFallback(1440, undefined, false)).toBe(true)
        expect(shouldArmResolutionFallback(1440, false, false)).toBe(false)
        expect(shouldArmResolutionFallback(1440, true, true)).toBe(false)
        expect(shouldArmResolutionFallback(1080, true, false)).toBe(false)
        expect(shouldArmResolutionFallback(720, true, false)).toBe(false)
        expect(shouldArmResolutionFallback(0, true, false)).toBe(false)
    })

    test('requests keyframe at 3s, downgrades live at 6s, and triggers one reconnect at 8.5s', async () => {
        let now = 1000
        const onRequestKeyframe = jest.fn()
        const onLiveDowngrade = jest.fn()
        const onReconnectAtFallback = jest.fn()

        const handle = startResolutionFallbackWatch({
            hasVideoFrame: () => false,
            isConnected: () => true,
            onRequestKeyframe,
            onLiveDowngrade,
            onReconnectAtFallback,
            nowFn: () => now,
            pollMs: 250,
        })

        // Initial tick establishes connectedSinceMs
        await jest.advanceTimersByTimeAsync(250)
        expect(onRequestKeyframe).not.toHaveBeenCalled()

        now += RESOLUTION_FALLBACK_KEYFRAME_MS
        await jest.advanceTimersByTimeAsync(250)
        expect(onRequestKeyframe).toHaveBeenCalledTimes(1)
        expect(onLiveDowngrade).not.toHaveBeenCalled()

        now += RESOLUTION_FALLBACK_DOWNGRADE_MS - RESOLUTION_FALLBACK_KEYFRAME_MS
        await jest.advanceTimersByTimeAsync(250)
        expect(onLiveDowngrade).toHaveBeenCalledTimes(1)
        expect(onLiveDowngrade).toHaveBeenCalledWith(RESOLUTION_FALLBACK_TARGET)
        expect(onReconnectAtFallback).not.toHaveBeenCalled()

        now += RESOLUTION_FALLBACK_RECONNECT_MS - RESOLUTION_FALLBACK_DOWNGRADE_MS
        await jest.advanceTimersByTimeAsync(250)
        expect(onReconnectAtFallback).toHaveBeenCalledTimes(1)
        expect(onReconnectAtFallback).toHaveBeenCalledWith(RESOLUTION_FALLBACK_TARGET)

        // Further ticks must not re-fire
        now += 5000
        await jest.advanceTimersByTimeAsync(1000)
        expect(onRequestKeyframe).toHaveBeenCalledTimes(1)
        expect(onLiveDowngrade).toHaveBeenCalledTimes(1)
        expect(onReconnectAtFallback).toHaveBeenCalledTimes(1)

        handle.stop()
    })

    test('cancels cleanly when a video frame arrives before downgrade', async () => {
        let now = 1000
        let frameArrived = false
        const onRequestKeyframe = jest.fn()
        const onLiveDowngrade = jest.fn()
        const onReconnectAtFallback = jest.fn()

        const handle = startResolutionFallbackWatch({
            hasVideoFrame: () => frameArrived,
            isConnected: () => true,
            onRequestKeyframe,
            onLiveDowngrade,
            onReconnectAtFallback,
            nowFn: () => now,
            pollMs: 250,
        })

        await jest.advanceTimersByTimeAsync(250)
        now += RESOLUTION_FALLBACK_KEYFRAME_MS
        await jest.advanceTimersByTimeAsync(250)
        expect(onRequestKeyframe).toHaveBeenCalledTimes(1)

        frameArrived = true
        await jest.advanceTimersByTimeAsync(250)

        now += 10_000
        await jest.advanceTimersByTimeAsync(1000)
        expect(onLiveDowngrade).not.toHaveBeenCalled()
        expect(onReconnectAtFallback).not.toHaveBeenCalled()
        handle.stop()
    })

    test('does not advance timer while disconnected', async () => {
        let now = 1000
        let connected = false
        const onRequestKeyframe = jest.fn()
        const onLiveDowngrade = jest.fn()
        const onReconnectAtFallback = jest.fn()

        const handle = startResolutionFallbackWatch({
            hasVideoFrame: () => false,
            isConnected: () => connected,
            onRequestKeyframe,
            onLiveDowngrade,
            onReconnectAtFallback,
            nowFn: () => now,
            pollMs: 250,
        })

        now += 15_000
        await jest.advanceTimersByTimeAsync(250)
        expect(onRequestKeyframe).not.toHaveBeenCalled()

        connected = true
        await jest.advanceTimersByTimeAsync(250)
        expect(onRequestKeyframe).not.toHaveBeenCalled()
        handle.stop()
    })

    test('sendResolutionPreference sends VideoPreference, userRequestedResolutionUpdate, and optional keyframe', () => {
        const send = jest.fn()
        const requestKeyframeRequest = jest.fn()
        const player: any = {
            getChannelProcessor: () => ({ send, requestKeyframeRequest }),
        }
        sendResolutionPreference(player, 1080, true)
        expect(send).toHaveBeenCalledTimes(2)
        expect(JSON.parse(send.mock.calls[0][0])).toEqual({
            message: 'VideoPreference',
            type: 'VideoPreference',
            resolution: { width: 1920, height: 1080 },
            dimensions: { width: 1920, height: 1080 },
            maxFPS: 60,
        })
        expect(JSON.parse(send.mock.calls[1][0])).toEqual({
            message: 'userRequestedResolutionUpdate',
            resolutionAlias: '1080',
        })
        expect(requestKeyframeRequest).toHaveBeenCalledTimes(1)
    })
})
