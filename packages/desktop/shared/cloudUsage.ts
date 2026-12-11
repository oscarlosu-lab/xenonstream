// Cloud play time per calendar month, kept on this device. Pure functions only, so they can be unit tested.
//
// Only time with a running game picture is counted: queue, provisioning and anything shown before the
// first video frame (such as pre-roll ads) is left out. The figure is an estimate made by this app;
// Xbox keeps its own count, which is the one that applies.

export interface CloudUsageLedger {
    version: 1
    /** Seconds played per local calendar month, keyed "YYYY-MM". */
    months: Record<string, number>
}

/** How often a running stream reports its play time, so a crash loses at most this much. */
export const CLOUD_USAGE_TICK_MS = 60_000
/** Months kept in the ledger (the current one included). */
export const CLOUD_USAGE_KEEP_MONTHS = 13
/** A single report longer than this is treated as a clock jump and ignored. */
export const CLOUD_USAGE_MAX_SPAN_MS = 6 * 60 * 60 * 1000
/** Share of the monthly limit from which the counter warns. */
export const CLOUD_USAGE_WARN_RATIO = 0.8
/** Highest monthly limit accepted in settings (a month has about 744 hours). */
export const CLOUD_USAGE_MAX_LIMIT_HOURS = 744

const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/

export function emptyLedger(): CloudUsageLedger {
    return { version: 1, months: {} }
}

/** Local calendar month of a timestamp, e.g. "2026-12". */
export function monthKey(at: number): string {
    const date = new Date(at)
    return `${ date.getFullYear() }-${ String(date.getMonth() + 1).padStart(2, '0') }`
}

/** Cleans whatever is stored: unknown shapes become an empty ledger, bad months and values are dropped. */
export function normalizeLedger(value: unknown): CloudUsageLedger {
    const ledger = emptyLedger()
    const months = (value as { months?: unknown } | null | undefined)?.months
    if (!months || typeof months !== 'object' || Array.isArray(months)) return ledger
    for (const [key, seconds] of Object.entries(months as Record<string, unknown>)) {
        if (!MONTH_KEY.test(key) || typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) continue
        ledger.months[key] = seconds
    }
    return ledger
}

/** Start of the local month after the one that contains `at`. */
function nextMonthStart(at: number): number {
    const date = new Date(at)
    return new Date(date.getFullYear(), date.getMonth() + 1, 1).getTime()
}

/** Keeps only the newest CLOUD_USAGE_KEEP_MONTHS months. */
function prune(ledger: CloudUsageLedger): CloudUsageLedger {
    const keys = Object.keys(ledger.months).sort()
    const drop = keys.length - CLOUD_USAGE_KEEP_MONTHS
    if (drop <= 0) return ledger
    const months: Record<string, number> = {}
    for (const key of keys.slice(drop)) months[key] = ledger.months[key]
    return { version: 1, months }
}

/**
 * Adds the play time between two timestamps. A span that crosses midnight at the end of a month is
 * split between both months. Invalid, negative or implausibly long spans are ignored.
 * Returns a new ledger; the input is not changed.
 */
export function addPlaySpan(value: unknown, startedAt: number, endedAt: number): CloudUsageLedger {
    const ledger = normalizeLedger(value)
    if (!Number.isFinite(startedAt) || !Number.isFinite(endedAt) || endedAt <= startedAt) return ledger
    if (endedAt - startedAt > CLOUD_USAGE_MAX_SPAN_MS) return ledger

    let from = startedAt
    while (from < endedAt) {
        const until = Math.min(endedAt, nextMonthStart(from))
        const key = monthKey(from)
        ledger.months[key] = (ledger.months[key] ?? 0) + (until - from) / 1000
        from = until
    }
    return prune(ledger)
}

/** Seconds played in the month that contains `now`. */
export function usedSecondsThisMonth(value: unknown, now: number): number {
    return normalizeLedger(value).months[monthKey(now)] ?? 0
}

/** Cleans the monthly limit from settings: hours, 0 means no limit. */
export function normalizeLimitHours(value: unknown): number {
    const hours = typeof value === 'number' ? value : Number(value)
    if (!Number.isFinite(hours) || hours <= 0) return 0
    return Math.min(Math.round(hours), CLOUD_USAGE_MAX_LIMIT_HOURS)
}

export type CloudUsageLevel = 'none' | 'ok' | 'warn' | 'over'

export interface CloudUsageStatus {
    usedSeconds: number
    /** 0 when there is no limit. */
    limitSeconds: number
    /** null when there is no limit. */
    remainingSeconds: number | null
    level: CloudUsageLevel
}

export function cloudUsageStatus(usedSeconds: number, limitHours: unknown): CloudUsageStatus {
    const used = Number.isFinite(usedSeconds) && usedSeconds > 0 ? usedSeconds : 0
    const limitSeconds = normalizeLimitHours(limitHours) * 3600
    if (limitSeconds === 0) {
        return { usedSeconds: used, limitSeconds: 0, remainingSeconds: null, level: 'none' }
    }
    const remainingSeconds = Math.max(0, limitSeconds - used)
    const level: CloudUsageLevel = used >= limitSeconds ? 'over' : (used >= limitSeconds * CLOUD_USAGE_WARN_RATIO ? 'warn' : 'ok')
    return { usedSeconds: used, limitSeconds, remainingSeconds, level }
}

/** Whole hours and minutes (rounded down) for display. */
export function splitHoursMinutes(seconds: number): { hours: number, minutes: number } {
    const totalMinutes = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds / 60) : 0
    return { hours: Math.floor(totalMinutes / 60), minutes: totalMinutes % 60 }
}
