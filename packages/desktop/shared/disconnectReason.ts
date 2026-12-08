export type ServerDisconnectReason =
    | 'KickForOutOfStreamingTime'
    | 'KickByNewSession'
    | 'KickForBeingIdle'
    | 'Unknown'

export interface KeepaliveDisconnectInfo {
    disconnected: boolean
    reason: ServerDisconnectReason
    rawReason?: string
}

const KNOWN_REASONS: Record<string, ServerDisconnectReason> = {
    kickforoutofstreamingtime: 'KickForOutOfStreamingTime',
    outofstreamtime: 'KickForOutOfStreamingTime',
    kickbynewsession: 'KickByNewSession',
    kickforbeingidle: 'KickForBeingIdle',
}

export function parseKeepaliveDisconnect(payload: unknown): KeepaliveDisconnectInfo {
    if (!payload || typeof payload !== 'object') {
        return { disconnected: false, reason: 'Unknown' }
    }
    const p = payload as Record<string, any>
    const candidates = [
        p.reason,
        p.disconnectReason,
        p.serverInitiatedDisconnect?.reason,
        p.errorDetails?.code,
        p.state === 'Failed' ? p.errorDetails?.message : undefined,
    ]
    for (const raw of candidates) {
        if (typeof raw !== 'string' || raw.trim() === '') continue
        const key = raw.trim().toLowerCase()
        if (KNOWN_REASONS[key]) {
            return { disconnected: true, reason: KNOWN_REASONS[key], rawReason: raw.trim() }
        }
        if (key.includes('kickforoutofstreamingtime') || key.includes('outofstreamingtime')) {
            return { disconnected: true, reason: 'KickForOutOfStreamingTime', rawReason: raw.trim() }
        }
        if (key.includes('kickbynewsession')) {
            return { disconnected: true, reason: 'KickByNewSession', rawReason: raw.trim() }
        }
        if (key.includes('kickforbeingidle')) {
            return { disconnected: true, reason: 'KickForBeingIdle', rawReason: raw.trim() }
        }
    }
    if (p.serverInitiatedDisconnect === true) {
        return { disconnected: true, reason: 'Unknown' }
    }
    return { disconnected: false, reason: 'Unknown' }
}
