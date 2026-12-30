// Cloud play time the account has left, as Xbox reports it while a cloud game runs. Pure functions only.
//
// The message comes when the game starts and is the same for every game: it is the balance of the account, not of the
// game. It only goes down while playing.

import { CLOUD_USAGE_MAX_LIMIT_HOURS } from './cloudUsage'

export const GAME_TIME_TARGET = '/streaming/systemUi/messages/ShowGameTimeNotification'

/** Below this the remaining time is worth an interruption. */
export const TIME_LEFT_WARN_SECONDS = 10 * 60
const WARN_AT_SECONDS = [TIME_LEFT_WARN_SECONDS, 5 * 60]
/** How long each reminder stays on the picture. */
const WARN_SHOWN_SECONDS = 15
const LAST_SECONDS = 60
const MAX_SECONDS = CLOUD_USAGE_MAX_LIMIT_HOURS * 3600
// Allow summing monthly quota + purchased packs up to one full year while still rejecting bogus values (e.g. 1e12).
export const MAX_MULTI_BUCKET_SECONDS = 365 * 24 * 3600

export interface TimeLeftReading {
    seconds: number
    /** When it was valid (ms). */
    at: number
}

function validSeconds(value: unknown, maxSeconds = MAX_SECONDS): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= maxSeconds
}

/**
 * Sums all finite cloud play-time buckets (base quota + purchased time packs).
 * Entries marked unlimited, non-finite, negative, or implausibly large are ignored.
 */
export function sumFiniteTimeBuckets(buckets: unknown): number | undefined {
    if (!Array.isArray(buckets) || buckets.length === 0) {
        return undefined
    }
    let total = 0
    let found = false
    for (const raw of buckets) {
        if (!raw || typeof raw !== 'object') {
            continue
        }
        const entry = raw as Record<string, unknown>
        if (entry.IsUnlimited === true || entry.isUnlimited === true || entry.unlimited === true) {
            return undefined
        }
        const secCandidate = entry.SecondsLeft ?? entry.secondsLeft ?? entry.RemainingSeconds ?? entry.remainingSeconds
        const minCandidate = entry.RemainingMinutes ?? entry.remainingMinutes
        let bucketSeconds: number | undefined
        if (typeof secCandidate === 'number') {
            bucketSeconds = secCandidate
        } else if (typeof minCandidate === 'number' && Number.isFinite(minCandidate)) {
            bucketSeconds = minCandidate * 60
        }
        if (bucketSeconds !== undefined && validSeconds(bucketSeconds, MAX_MULTI_BUCKET_SECONDS)) {
            total += bucketSeconds
            found = true
        }
    }
    if (!found || !validSeconds(total, MAX_MULTI_BUCKET_SECONDS)) {
        return undefined
    }
    return total
}

function hasUnlimitedBucket(buckets: unknown): boolean {
    if (!Array.isArray(buckets)) {
        return false
    }
    return buckets.some((raw) => {
        if (!raw || typeof raw !== 'object') {
            return false
        }
        const entry = raw as Record<string, unknown>
        return entry.IsUnlimited === true || entry.isUnlimited === true || entry.unlimited === true
    })
}

/** Remaining seconds of a message from the stream; undefined when it says nothing about a running timer. */
export function timeLeftFromMessage(message: unknown): number | undefined {
    const { target, content } = (message ?? {}) as { target?: unknown; content?: unknown }
    if (target !== GAME_TIME_TARGET) return undefined
    let data = content
    if (typeof content === 'string') {
        try {
            data = JSON.parse(content)
        } catch {
            return undefined
        }
    }
    const payload = (data ?? {}) as Record<string, unknown>
    if (payload.IsTimerActive !== true) {
        return undefined
    }
    const rawBuckets = payload.Buckets ?? payload.buckets ?? payload.TimeBuckets ?? payload.timeBuckets ?? payload.Entitlements ?? payload.entitlements
    if (hasUnlimitedBucket(rawBuckets)) {
        return undefined
    }
    const bucketTotal = sumFiniteTimeBuckets(rawBuckets)
    if (bucketTotal !== undefined) {
        return bucketTotal
    }
    const { SecondsLeft } = payload
    return validSeconds(SecondsLeft) ? SecondsLeft : undefined
}

export function normalizeReading(value: unknown): TimeLeftReading | undefined {
    const { seconds, at } = (value ?? {}) as { seconds?: unknown; at?: unknown }
    return validSeconds(seconds, MAX_MULTI_BUCKET_SECONDS) && typeof at === 'number' && Number.isFinite(at) && at > 0 ? { seconds, at } : undefined
}

/** Takes play time off the last reading, so it stays right after a long game. */
export function deductPlayed(value: unknown, startedAt: number, endedAt: number): TimeLeftReading | undefined {
    const reading = normalizeReading(value)
    if (!reading || !Number.isFinite(startedAt) || !Number.isFinite(endedAt)) return reading
    const from = Math.max(startedAt, reading.at)
    if (endedAt <= from) return reading
    return { seconds: Math.max(0, reading.seconds - (endedAt - from) / 1000), at: endedAt }
}

/** What is left of a reading while the game keeps running. */
export function secondsLeftAt(reading: TimeLeftReading, now: number): number {
    return Math.max(0, reading.seconds - Math.max(0, now - reading.at) / 1000)
}

/** Reminder on the picture: for a moment at 10 and 5 minutes, and during the last minute. */
export function remindTimeLeft(seconds: number): boolean {
    return seconds <= LAST_SECONDS || WARN_AT_SECONDS.some((mark) => seconds <= mark && seconds > mark - WARN_SHOWN_SECONDS)
}
