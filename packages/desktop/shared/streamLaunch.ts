// Pure timing and decision helpers for the stream start path (no Electron, DOM or network access).

export interface LaunchMark {
    name: string
    at: number // epoch milliseconds (Date.now()), shared by the main and renderer processes
}

export interface LaunchStep {
    name: string
    sinceStartMs: number
    deltaMs: number
}

export interface LaunchSummary {
    startedAt: number
    totalMs: number
    steps: LaunchStep[]
}

// Adds a mark unless one with the same name is already recorded (only the first occurrence counts).
export function addLaunchMark(marks: LaunchMark[], name: string, at: number): boolean {
    if (!Number.isFinite(at) || marks.some((mark) => mark.name === name)) {
        return false
    }
    marks.push({ name, at })
    return true
}

// Merges marks from several sources (main + renderer), keeping the earliest of each name, sorted by time.
export function mergeLaunchMarks(...sources: Array<ReadonlyArray<LaunchMark> | undefined>): LaunchMark[] {
    const earliest = new Map<string, number>()
    for (const source of sources) {
        for (const mark of source ?? []) {
            if (!mark || typeof mark.name !== 'string' || !Number.isFinite(mark.at)) {
                continue
            }
            const known = earliest.get(mark.name)
            if (known === undefined || mark.at < known) {
                earliest.set(mark.name, mark.at)
            }
        }
    }
    return Array.from(earliest, ([name, at]) => ({ name, at })).sort((a, b) => a.at - b.at)
}

export function summarizeLaunch(marks: ReadonlyArray<LaunchMark>): LaunchSummary | null {
    const sorted = mergeLaunchMarks(marks)
    if (sorted.length === 0) {
        return null
    }
    const startedAt = sorted[0].at
    let previous = startedAt
    const steps = sorted.map((mark) => {
        const step = { name: mark.name, sinceStartMs: mark.at - startedAt, deltaMs: mark.at - previous }
        previous = mark.at
        return step
    })
    return { startedAt, totalMs: previous - startedAt, steps }
}

// One log line, e.g. "play-request=0 state:Provisioning=+412 ... first-frame=+9830 (total 9830ms)"
export function formatLaunchSummary(summary: LaunchSummary | null): string {
    if (summary === null) {
        return '(no marks)'
    }
    const parts = summary.steps.map((step) => `${step.name}=+${Math.round(step.sinceStartMs)}`)
    return `${parts.join(' ')} (total ${Math.round(summary.totalMs)}ms)`
}

export function medianMs(values: ReadonlyArray<number>): number | null {
    const finite = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b)
    if (finite.length === 0) {
        return null
    }
    const middle = Math.floor(finite.length / 2)
    return finite.length % 2 === 1 ? finite[middle] : (finite[middle - 1] + finite[middle]) / 2
}

// ---- Session state polling -------------------------------------------------------------------

export const FAST_STATE_POLL_MS = 250
export const SLOW_STATE_POLL_MS = 1000
export const FAST_POLL_WINDOW_MS = 10_000
// Provisioning can take a while on a cold server: keep polling fast for it, but not forever.
export const FAST_PROVISIONING_LIMIT_MS = 45_000

const FAST_STATES = new Set(['Provisioning', 'ReadyToConnect'])

// Delay before the next /state poll. Never faster than the old 1000 ms while queued.
export function nextStatePollDelayMs(state: string | undefined, elapsedMs: number): number {
    if (state === 'WaitingForResources') {
        return SLOW_STATE_POLL_MS
    }
    if (elapsedMs < FAST_POLL_WINDOW_MS) {
        return FAST_STATE_POLL_MS
    }
    if (state !== undefined && FAST_STATES.has(state) && elapsedMs < FAST_PROVISIONING_LIMIT_MS) {
        return FAST_STATE_POLL_MS
    }
    return SLOW_STATE_POLL_MS
}

// How long a launch may stay in one state before it counts as stuck. Far above anything seen on a working
// launch, because a console that has to wake up also goes through here.
export const PROVISIONING_STUCK_MS = 180_000
export const LAUNCH_STUCK_MS = 60_000

/**
 * True when a launch has been in the same state (or failing to answer, state 'error') for too long.
 * Waiting in the queue is never a fault: it can take as long as it takes.
 */
export function isLaunchStuck(state: string | undefined, inStateMs: number): boolean {
    if (state === 'WaitingForResources') {
        return false
    }
    return inStateMs >= (state === 'Provisioning' ? PROVISIONING_STUCK_MS : LAUNCH_STUCK_MS)
}

// ---- First picture ---------------------------------------------------------------------------

// Cloud servers start at 1440p and restart the picture (about 3 s) when a lower resolution is asked for.
const CLOUD_START_HEIGHT = 1440
export const PICTURE_WAIT_LIMIT_MS = 6000

/** True when the loading screen should stay up until the picture arrives in the resolution the user chose. */
export function waitsForChosenPicture(streamType: string, height: number): boolean {
    return streamType === 'cloud' && height > 0 && height < CLOUD_START_HEIGHT
}

// Delay before re-asking for an SDP/ICE answer that came back 204 (not ready yet).
export function exchangeRetryDelayMs(attempt: number): number {
    return attempt < 4 ? 250 : 750
}

// ---- ICE candidate sending -------------------------------------------------------------------

export const EARLY_ICE_DEADLINE_MS = 1500
export const FULL_ICE_TIMEOUT_MS = 4000

export interface IceDecisionInput {
    candidates: ReadonlyArray<string> // raw "candidate:..." lines gathered so far
    gatheringComplete: boolean
    elapsedMs: number // since gathering started
    allowEarly: boolean
    earlyDeadlineMs?: number
    fullTimeoutMs?: number
}

export type IceDecision =
    | { send: false }
    | { send: true; reason: 'complete' | 'usable-set' | 'early-deadline' | 'timeout'; early: boolean }

function candidateType(line: string): { udp: boolean; typ: string } {
    const parts = line.trim().split(/\s+/)
    const typIndex = parts.indexOf('typ')
    return {
        udp: (parts[2] || '').toLowerCase() === 'udp',
        typ: typIndex >= 0 ? (parts[typIndex + 1] || '').toLowerCase() : '',
    }
}

// A UDP host candidate plus a UDP server-reflexive one covers LAN and the usual NAT setup.
export function hasUsableIceSet(candidates: ReadonlyArray<string>): boolean {
    let host = false
    let srflx = false
    for (const line of candidates) {
        const { udp, typ } = candidateType(line)
        if (!udp) {
            continue
        }
        host = host || typ === 'host'
        srflx = srflx || typ === 'srflx'
    }
    return host && srflx
}

function hasUdpCandidate(candidates: ReadonlyArray<string>): boolean {
    return candidates.some((line) => candidateType(line).udp)
}

export function decideIceSend(input: IceDecisionInput): IceDecision {
    const earlyDeadline = input.earlyDeadlineMs ?? EARLY_ICE_DEADLINE_MS
    const fullTimeout = input.fullTimeoutMs ?? FULL_ICE_TIMEOUT_MS

    if (input.gatheringComplete) {
        return { send: true, reason: 'complete', early: false }
    }
    if (input.allowEarly) {
        if (hasUsableIceSet(input.candidates)) {
            return { send: true, reason: 'usable-set', early: true }
        }
        if (input.elapsedMs >= earlyDeadline && hasUdpCandidate(input.candidates)) {
            return { send: true, reason: 'early-deadline', early: true }
        }
    }
    if (input.elapsedMs >= fullTimeout) {
        return { send: true, reason: 'timeout', early: false }
    }
    return { send: false }
}

// After an early send ended in a failed connection, use full gathering for a while.
export const EARLY_ICE_BACKOFF_MS = 7 * 24 * 60 * 60 * 1000

export function shouldUseEarlyIce(lastEarlyFailureAt: number | null | undefined, now: number): boolean {
    if (typeof lastEarlyFailureAt !== 'number' || !Number.isFinite(lastEarlyFailureAt)) {
        return true
    }
    return now - lastEarlyFailureAt >= EARLY_ICE_BACKOFF_MS || lastEarlyFailureAt > now
}

// ---- Queue information -----------------------------------------------------------------------

export interface QueueInfo {
    waitSeconds: number | null
    position: number | null
}

function nonNegativeNumber(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        return value
    }
    if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
        return Number(value.trim())
    }
    return null
}

const POSITION_KEYS = ['queuePosition', 'positionInQueue', 'userPosition', 'position']

// The wait time API is not documented: read what is there and report nothing we cannot find.
export function extractQueueInfo(...sources: unknown[]): QueueInfo {
    let waitSeconds: number | null = null
    let position: number | null = null
    for (const source of sources) {
        if (source === null || typeof source !== 'object') {
            continue
        }
        const record = source as Record<string, unknown>
        if (waitSeconds === null) {
            waitSeconds = nonNegativeNumber(record.estimatedTotalWaitTimeInSeconds)
        }
        if (position === null) {
            for (const key of POSITION_KEYS) {
                const found = nonNegativeNumber(record[key])
                if (found !== null && Number.isInteger(found) && found > 0) {
                    position = found
                    break
                }
            }
        }
    }
    return { waitSeconds, position }
}

// Queue data changes slowly: refresh the wait time estimate at most this often.
export const QUEUE_REFRESH_MS = 30_000
