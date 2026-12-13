import { isTemporaryTokenError, requestStreamingTokens, StreamTokenSource } from '../../main/helpers/streamingTokens'

const OPTIONS = { timeoutMs: 20_000, attempts: 3, cloudTimeoutMs: 10_000, cloudAttempts: 2 }
const httpError = (status: number) => new Error('Error fetching x. Details:' + JSON.stringify({ statuscode: status }, null, 2))
const never = () => new Promise<string>(() => {})

type Answer = () => Promise<string>

function source(answers: Record<string, Answer>) {
    const asked: string[] = []
    const value: StreamTokenSource<string> = {
        getGssvToken: () => Promise.resolve({ data: { Token: 'user' } }),
        getStreamToken: (_token, offering) => {
            asked.push(offering)
            return answers[offering]()
        },
    }
    return { value, asked }
}

const ok = (name: string): Answer => () => Promise.resolve(name)
const fails = (status: number): Answer => () => Promise.reject(httpError(status))

describe('requestStreamingTokens', () => {
    beforeEach(() => {
        jest.useFakeTimers({ doNotFake: ['queueMicrotask'] })
    })

    afterEach(() => {
        jest.clearAllTimers()
        jest.useRealTimers()
    })

    it('returns both tokens when both services answer', async () => {
        const { value, asked } = source({ xhome: ok('home'), xgpuweb: ok('cloud') })
        await expect(requestStreamingTokens(value, OPTIONS)).resolves.toEqual({ xHomeToken: 'home', xCloudToken: 'cloud', cloudIsFree: false, retryLater: false })
        expect(asked).toEqual(['xhome', 'xgpuweb'])
        expect(jest.getTimerCount()).toBe(0)
    })

    it('keeps Remote Play when the cloud never answers, within 20 seconds', async () => {
        const { value } = source({ xhome: ok('home'), xgpuweb: never })
        const result = requestStreamingTokens(value, OPTIONS)
        await jest.advanceTimersByTimeAsync(20_000)
        await expect(result).resolves.toEqual({ xHomeToken: 'home', xCloudToken: undefined, cloudIsFree: false, retryLater: true })
        expect(jest.getTimerCount()).toBe(0)
    })

    it('keeps the cloud when Remote Play never answers', async () => {
        const { value } = source({ xhome: never, xgpuweb: ok('cloud') })
        const result = requestStreamingTokens(value, OPTIONS)
        await jest.advanceTimersByTimeAsync(60_000)
        await expect(result).resolves.toEqual({ xHomeToken: undefined, xCloudToken: 'cloud', cloudIsFree: false, retryLater: true })
    })

    it('recovers when the cloud answers the second request', async () => {
        let calls = 0
        const { value } = source({ xhome: ok('home'), xgpuweb: () => ++calls === 1 ? never() : Promise.resolve('cloud') })
        const result = requestStreamingTokens(value, OPTIONS)
        await jest.advanceTimersByTimeAsync(10_000)
        await expect(result).resolves.toMatchObject({ xCloudToken: 'cloud', retryLater: false })
    })

    it('uses the free-to-play offering without a subscription', async () => {
        const { value } = source({ xhome: ok('home'), xgpuweb: fails(403), xgpuwebf2p: ok('free') })
        await expect(requestStreamingTokens(value, OPTIONS)).resolves.toMatchObject({ xCloudToken: 'free', cloudIsFree: true, retryLater: false })
    })

    it('keeps the subscription when its server fails once', async () => {
        let calls = 0
        const { value, asked } = source({ xhome: ok('home'), xgpuweb: () => ++calls === 1 ? Promise.reject(httpError(503)) : Promise.resolve('cloud'), xgpuwebf2p: ok('free') })
        await expect(requestStreamingTokens(value, OPTIONS)).resolves.toMatchObject({ xCloudToken: 'cloud', cloudIsFree: false, retryLater: false })
        expect(asked).not.toContain('xgpuwebf2p')
    })

    it('opens with the free-to-play games and asks again when the server keeps failing', async () => {
        const { value } = source({ xhome: ok('home'), xgpuweb: fails(503), xgpuwebf2p: ok('free') })
        await expect(requestStreamingTokens(value, OPTIONS)).resolves.toMatchObject({ xCloudToken: 'free', cloudIsFree: true, retryLater: true })
    })

    it('does not ask again when the cloud is refused, but does after a server error', async () => {
        const refused = source({ xhome: ok('home'), xgpuweb: fails(403), xgpuwebf2p: fails(403) })
        await expect(requestStreamingTokens(refused.value, OPTIONS)).resolves.toMatchObject({ xCloudToken: undefined, retryLater: false })
        expect(refused.asked).toEqual(['xhome', 'xgpuweb', 'xgpuwebf2p'])

        const down = source({ xhome: ok('home'), xgpuweb: fails(503), xgpuwebf2p: fails(403) })
        await expect(requestStreamingTokens(down.value, OPTIONS)).resolves.toMatchObject({ xCloudToken: undefined, retryLater: true })
    })

    it('fails when neither service can be used', async () => {
        const { value } = source({ xhome: fails(401), xgpuweb: fails(403), xgpuwebf2p: fails(403) })
        await expect(requestStreamingTokens(value, OPTIONS)).rejects.toThrow('401')
    })

    it('tells temporary errors from refusals', () => {
        expect([408, 429, 500, 503].every((status) => isTemporaryTokenError(httpError(status)))).toBe(true)
        expect([400, 401, 403, 404].some((status) => isTemporaryTokenError(httpError(status)))).toBe(false)
        expect(isTemporaryTokenError(new Error('Unhandled error:{"code":"ENOTFOUND"}'))).toBe(true)
    })
})
