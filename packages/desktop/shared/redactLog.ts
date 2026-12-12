// Removes sign-in keys from debug log arguments, so a log can be shared to ask for help.

export const HIDDEN = '[hidden]'

const SECRET_NAME = 'token|authorization|cookie|secret|password|rpsticket|device_?code|user_?code'
const SECRET_KEY = new RegExp(`${SECRET_NAME}|^(?:lpt|uhs|otc)$`, 'i')
const MAX_DEPTH = 10

// JSON inside a string, also when it was stringified more than once (\"gsToken\":\"...\")
const JSON_SECRET = new RegExp(
    `(\\\\*")([^"\\\\]*(?:${SECRET_NAME})[^"\\\\]*|lpt|uhs|otc)\\1(\\s*:\\s*)(?:\\1.*?\\1|\\[.*?\\])`,
    'gis',
)
const QUERY_SECRET = new RegExp(`\\b([\\w-]*(?:${SECRET_NAME})|lpt|uhs|otc)=[^&\\s"'\\\\]+`, 'gi')

export function redactText(text: string): string {
    return text
        .replace(JSON_SECRET, (_match, quote: string, key: string, colon: string) => quote + key + quote + colon + quote + HIDDEN + quote)
        .replace(QUERY_SECRET, (_match, key: string) => key + '=' + HIDDEN)
        .replace(/\bXBL3\.0 x=[^\s"'\\]+/gi, 'XBL3.0 ' + HIDDEN)
        .replace(/\bBearer\s+[^\s"'\\]+/gi, 'Bearer ' + HIDDEN)
        .replace(/\beyJ[\w-]{8,}(?:\.[\w-]*)+/g, HIDDEN)
}

function redactValue(value: unknown, seen: WeakMap<object, unknown>, depth: number): unknown {
    if (typeof value === 'string') {
        return redactText(value)
    }
    if (typeof value !== 'object' || value === null || value instanceof Date || ArrayBuffer.isView(value)) {
        return value
    }
    if (seen.has(value)) {
        return seen.get(value)
    }
    if (depth >= MAX_DEPTH) {
        return '[...]'
    }

    const copy: Record<string, unknown> | unknown[] = Array.isArray(value) ? [] : {}
    seen.set(value, copy)
    if (value instanceof Error) {
        (copy as Record<string, unknown>).error = redactText(value.stack ?? `${value.name}: ${value.message}`)
    }
    for (const [key, item] of Object.entries(value)) {
        const isSecret = SECRET_KEY.test(key) && (typeof item === 'string' || (typeof item === 'object' && item !== null))
        ;(copy as Record<string, unknown>)[key] = isSecret ? HIDDEN : redactValue(item, seen, depth + 1)
    }
    return copy
}

// Returns a copy without keys; the original value is never changed.
export function redactLog(value: unknown): unknown {
    return redactValue(value, new WeakMap(), 0)
}
