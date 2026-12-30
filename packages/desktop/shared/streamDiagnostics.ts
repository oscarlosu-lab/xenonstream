/**
 * Pure diagnostic helpers for passive startup audio jitter-buffer probing (E2)
 * and WebRTC input data-channel cadence logging (E3).
 * These helpers never alter WebRTC, audio, or gamepad behavior.
 */

export interface StartupAudioProbeState {
    startedAtMs: number
    previousDelaySeconds: number | null
    previousEmittedCount: number | null
    sampleCount: number
    peakMs: number | null
    lastMs: number | null
    maxJumpMs: number | null
}

export function createStartupAudioProbe(startedAtMs = Date.now()): StartupAudioProbeState {
    return {
        startedAtMs,
        previousDelaySeconds: null,
        previousEmittedCount: null,
        sampleCount: 0,
        peakMs: null,
        lastMs: null,
        maxJumpMs: null,
    }
}

export function recordStartupAudioSample(
    state: StartupAudioProbeState,
    delaySeconds: unknown,
    emittedCount: unknown,
): number | null {
    if (
        typeof delaySeconds !== 'number'
        || typeof emittedCount !== 'number'
        || !Number.isFinite(delaySeconds)
        || !Number.isFinite(emittedCount)
    ) {
        return null
    }

    const prevDelay = state.previousDelaySeconds
    const prevEmitted = state.previousEmittedCount
    state.previousDelaySeconds = delaySeconds
    state.previousEmittedCount = emittedCount

    if (prevDelay === null || prevEmitted === null || emittedCount <= prevEmitted) {
        return null
    }

    const intervalMs = Math.max(0, Math.round(((delaySeconds - prevDelay) / (emittedCount - prevEmitted)) * 1000))
    if (state.lastMs !== null) {
        const jump = Math.abs(intervalMs - state.lastMs)
        state.maxJumpMs = state.maxJumpMs === null ? jump : Math.max(state.maxJumpMs, jump)
    }
    state.lastMs = intervalMs
    state.peakMs = state.peakMs === null ? intervalMs : Math.max(state.peakMs, intervalMs)
    state.sampleCount += 1
    return intervalMs
}

export function formatStartupAudioSummary(state: StartupAudioProbeState): string {
    if (state.sampleCount === 0 || state.peakMs === null || state.lastMs === null) {
        return 'audio-startup-probe samples=0'
    }
    const jump = state.maxJumpMs === null ? 0 : state.maxJumpMs
    return `audio-startup-probe samples=${state.sampleCount} peak=${state.peakMs}ms final=${state.lastMs}ms maxJump=${jump}ms`
}

export interface InputChannelSample {
    id: string
    state: string
    messagesSent: number
    bytesSent: number
    timestampMs: number
}

export function extractInputChannelSample(
    stats: RTCStatsReport,
    fallbackNowMs = Date.now(),
): InputChannelSample | null {
    let found: InputChannelSample | null = null
    stats.forEach((report: any) => {
        if (
            report?.type === 'data-channel'
            && typeof report.label === 'string'
            && report.label.toLowerCase() === 'input'
        ) {
            const rawTs = report.timestamp
            found = {
                id: String(report.id ?? 'input'),
                state: typeof report.state === 'string' ? report.state : 'unknown',
                messagesSent: typeof report.messagesSent === 'number' ? report.messagesSent : 0,
                bytesSent: typeof report.bytesSent === 'number' ? report.bytesSent : 0,
                timestampMs: typeof rawTs === 'number' && Number.isFinite(rawTs) && rawTs > 0 ? rawTs : fallbackNowMs,
            }
        }
    })
    return found
}

export function formatInputChannelTiming(
    current: InputChannelSample,
    previous?: InputChannelSample,
): string {
    const parts = [
        '[stream-path] input channel',
        `state=${current.state}`,
        `msgs=${current.messagesSent}`,
        `bytes=${current.bytesSent}`,
    ]
    if (previous && previous.id === current.id && current.messagesSent >= previous.messagesSent) {
        const dtSec = (current.timestampMs - previous.timestampMs) / 1000
        const msgDelta = current.messagesSent - previous.messagesSent
        if (dtSec > 0) {
            parts.push(`rate=${(msgDelta / dtSec).toFixed(1)}/s`)
        }
    }
    return parts.join(' ')
}
