import { RequestTimeoutError, retryWithTimeout } from './asyncTimeout'

// The parts of xal-node's Msal used here
export interface StreamTokenSource<T> {
    getGssvToken(): Promise<{ data: { Token: string } } | undefined>;
    getStreamToken(userToken: string, offering: string): Promise<T>;
}

export interface StreamingTokensResult<T> {
    xHomeToken: T | undefined;
    xCloudToken: T | undefined;
    // A service without a token did not answer or had a server error: worth asking again later.
    // False when the server refused it, for example because the account or country has no cloud gaming.
    retryLater: boolean;
}

export interface StreamingTokensOptions {
    timeoutMs: number;
    attempts: number;
    cloudTimeoutMs: number;
    cloudAttempts: number;
    onRetry?: (label: string, attempt: number, error: unknown) => void;
    onFailed?: (service: 'home' | 'cloud', error: unknown) => void;
}

// True when the same request may work later: no answer, no connection, rate limit or server error.
// xal-node rejects with an Error whose message contains the indented JSON details ("statuscode": 403).
export function isTemporaryTokenError(error: unknown): boolean {
    if (error instanceof RequestTimeoutError) {
        return true
    }
    const message = error instanceof Error ? error.message : String(error)
    const status = /"statuscode":\s*(\d{3})/i.exec(message)
    if (status === null) {
        return true
    }
    const code = Number(status[1])
    return code === 408 || code === 429 || code >= 500
}

// Asks for the Remote Play and cloud gaming tokens separately, so one service that fails or never answers
// does not take the other one down. Only rejects when neither can be used.
export async function requestStreamingTokens<T>(
    source: StreamTokenSource<T>,
    options: StreamingTokensOptions,
): Promise<StreamingTokensResult<T>> {
    const limits = (label: string, timeoutMs: number, attempts: number) => ({
        timeoutMs,
        attempts,
        label,
        onRetry: (attempt: number, error: unknown) => options.onRetry?.(label, attempt, error),
    })

    const gssvToken = await retryWithTimeout(() => source.getGssvToken(), limits('getGssvToken', options.timeoutMs, options.attempts))
    if (gssvToken === undefined) {
        throw new Error('No gssv token found. Please authenticate first.')
    }
    const userToken = gssvToken.data.Token

    // A refusal is an answer, so it is returned instead of thrown: only requests without an answer are repeated.
    const cloudToken = async (): Promise<{ token: T } | { error: unknown }> => {
        try {
            return { token: await source.getStreamToken(userToken, 'xgpuweb') }
        } catch (subscriptionError) {
            try {
                // Accounts without a subscription can only use the free-to-play offering
                return { token: await source.getStreamToken(userToken, 'xgpuwebf2p') }
            } catch (freeError) {
                return { error: isTemporaryTokenError(subscriptionError) ? subscriptionError : freeError }
            }
        }
    }

    const [home, cloud] = await Promise.all([
        retryWithTimeout(
            () => source.getStreamToken(userToken, 'xhome'),
            limits('getStreamToken(xhome)', options.timeoutMs, options.attempts),
        ).then((token) => ({ token }), (error: unknown) => ({ error })),
        retryWithTimeout(
            cloudToken,
            limits('getStreamToken(xgpuweb)', options.cloudTimeoutMs, options.cloudAttempts),
        ).catch((error: unknown) => ({ error })),
    ])

    let retryLater = false
    if ('error' in home) {
        options.onFailed?.('home', home.error)
        retryLater = isTemporaryTokenError(home.error)
    }
    if ('error' in cloud) {
        options.onFailed?.('cloud', cloud.error)
        retryLater = retryLater || isTemporaryTokenError(cloud.error)
    }
    if ('error' in home && 'error' in cloud) {
        throw home.error
    }

    return {
        xHomeToken: 'token' in home ? home.token : undefined,
        xCloudToken: 'token' in cloud ? cloud.token : undefined,
        retryLater,
    }
}
