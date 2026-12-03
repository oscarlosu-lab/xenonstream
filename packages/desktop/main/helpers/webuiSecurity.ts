const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/**
 * Returns the bind address for the optional WebUI server.
 * Defaults to loopback (127.0.0.1) unless LAN access is explicitly enabled.
 */
export function getWebUiBindHost(allowLan: boolean): string {
    return allowLan === true ? '0.0.0.0' : '127.0.0.1'
}

/**
 * Validates the HTTP Origin header for WebUI WebSocket upgrades to mitigate
 * Cross-Site WebSocket Hijacking (CSWSH).
 */
export function isAllowedWebUiOrigin(
    origin: string | undefined,
    hostHeader: string | undefined,
    allowLan: boolean,
): boolean {
    if (origin === undefined || origin.trim() === '') {
        return true
    }

    let parsed: URL
    try {
        parsed = new URL(origin)
    } catch {
        return false
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return false
    }

    const hostname = parsed.hostname.toLowerCase()
    if (LOOPBACK_HOSTS.has(hostname)) {
        return true
    }

    if (allowLan === true && typeof hostHeader === 'string' && hostHeader.trim() !== '') {
        return parsed.host.toLowerCase() === hostHeader.trim().toLowerCase()
    }

    return false
}
