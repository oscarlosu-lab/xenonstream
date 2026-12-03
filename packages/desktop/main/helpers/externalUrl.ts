const ALLOWED_EXTERNAL_PROTOCOLS = new Set(['https:', 'http:'])

/**
 * Validates and normalizes an external URL before passing it to shell.openExternal.
 * Only http: and https: URLs are permitted.
 */
export function parseSafeExternalUrl(rawUrl: unknown): string | null {
    if (typeof rawUrl !== 'string') {
        return null
    }
    const trimmed = rawUrl.trim()
    if (trimmed.length === 0) {
        return null
    }
    try {
        const parsed = new URL(trimmed)
        if (!ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol)) {
            return null
        }
        return parsed.toString()
    } catch {
        return null
    }
}

export function isAllowedExternalUrl(rawUrl: unknown): boolean {
    return parseSafeExternalUrl(rawUrl) !== null
}
