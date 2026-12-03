export class RequestTimeoutError extends Error {
    constructor(label: string, timeoutMs: number) {
        super(`${label} timed out after ${timeoutMs}ms`)
        this.name = 'RequestTimeoutError'
    }
}

/**
 * Runs an async factory with a hard timeout, always clearing the timer when
 * the underlying promise settles so no open timer handles leak.
 */
export async function withTimeout<T>(
    factory: () => Promise<T>,
    timeoutMs: number,
    label: string,
): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
            reject(new RequestTimeoutError(label, timeoutMs))
        }, timeoutMs)
    })

    try {
        return await Promise.race([factory(), timeoutPromise])
    } finally {
        if (timer !== undefined) {
            clearTimeout(timer)
        }
    }
}

export interface RetryTimeoutOptions {
    timeoutMs: number;
    attempts: number;
    label: string;
    onRetry?: (attempt: number, error: unknown) => void;
}

/**
 * Retries an async factory on RequestTimeoutError or transient errors up to `attempts` times.
 */
export async function retryWithTimeout<T>(
    factory: () => Promise<T>,
    options: RetryTimeoutOptions,
): Promise<T> {
    const maxAttempts = Math.max(1, options.attempts)
    let lastError: unknown

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            return await withTimeout(factory, options.timeoutMs, options.label)
        } catch (error) {
            lastError = error
            if (attempt < maxAttempts) {
                options.onRetry?.(attempt, error)
            }
        }
    }

    throw lastError
}
