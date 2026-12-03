import { RequestTimeoutError, retryWithTimeout, withTimeout } from '../../main/helpers/asyncTimeout'

describe('asyncTimeout helpers', () => {
    beforeEach(() => {
        jest.useFakeTimers({ doNotFake: ['queueMicrotask'] })
    })

    afterEach(() => {
        jest.clearAllTimers()
        jest.useRealTimers()
    })

    it('rejects with RequestTimeoutError when operation stalls and clears timer on success', async () => {
        const fast = withTimeout(() => Promise.resolve('ok'), 5000, 'fastOp')
        await expect(fast).resolves.toBe('ok')
        expect(jest.getTimerCount()).toBe(0)

        const stalled = withTimeout(() => new Promise(() => {}), 2000, 'stalledOp')
        const assertion = expect(stalled).rejects.toBeInstanceOf(RequestTimeoutError)
        await jest.advanceTimersByTimeAsync(2000)
        await assertion
        expect(jest.getTimerCount()).toBe(0)
    })

    it('retries timed-out attempts and resolves if a subsequent attempt succeeds', async () => {
        let calls = 0
        const onRetry = jest.fn()

        const promise = retryWithTimeout(
            () => {
                calls++
                if (calls < 3) {
                    return new Promise<string>(() => {})
                }
                return Promise.resolve('recovered')
            },
            { timeoutMs: 1000, attempts: 3, label: 'getStreamingTokens', onRetry },
        )

        await jest.advanceTimersByTimeAsync(1000)
        await jest.advanceTimersByTimeAsync(1000)

        await expect(promise).resolves.toBe('recovered')
        expect(calls).toBe(3)
        expect(onRetry).toHaveBeenCalledTimes(2)
        expect(jest.getTimerCount()).toBe(0)
    })

    it('rethrows RequestTimeoutError after exhausting all attempts', async () => {
        const promise = retryWithTimeout(
            () => new Promise<string>(() => {}),
            { timeoutMs: 500, attempts: 2, label: 'getStreamingTokens' },
        )

        const assertion = expect(promise).rejects.toThrow('getStreamingTokens timed out after 500ms')
        await jest.advanceTimersByTimeAsync(1000)
        await assertion
        expect(jest.getTimerCount()).toBe(0)
    })
})
