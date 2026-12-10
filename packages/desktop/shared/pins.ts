// Games pinned to Home, like the console's "Pins". Pure functions only, so they can be unit tested.

/** The console caps pins too; this keeps the Home row cheap to render on handhelds. */
export const PIN_LIMIT = 30

/** Cleans whatever is stored in settings: strings only, no duplicates, at most PIN_LIMIT. */
export function normalizePins(value: unknown): string[] {
    if (!Array.isArray(value)) return []
    const out: string[] = []
    for (const id of value) {
        if (typeof id !== 'string' || id === '' || out.includes(id)) continue
        out.push(id)
        if (out.length >= PIN_LIMIT) break
    }
    return out
}

export function isPinned(pins: unknown, titleId: string): boolean {
    return normalizePins(pins).includes(titleId)
}

/**
 * Pins a title (newest pin first, as on the console) or unpins it if it was pinned.
 * When the list is full the oldest pin makes room.
 */
export function togglePin(pins: unknown, titleId: string): { pins: string[], pinned: boolean } {
    const current = normalizePins(pins)
    if (current.includes(titleId)) {
        return { pins: current.filter((id) => id !== titleId), pinned: false }
    }
    if (typeof titleId !== 'string' || titleId === '') return { pins: current, pinned: false }
    return { pins: [titleId, ...current].slice(0, PIN_LIMIT), pinned: true }
}
