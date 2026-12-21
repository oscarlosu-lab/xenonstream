import { CATALOG_LETTERS, CatalogLetter, LetterCount } from './catalogFilters'

export const LETTER_WHEEL_HOLD_MS = 320
export const LETTER_WHEEL_STICK_DEADZONE = 0.42

export interface LetterWheelItem {
    letter: CatalogLetter
    label: string
    count: number
    disabled: boolean
}

export interface RtHoldState {
    downAt?: number
    openedWheel: boolean
}

export type RtHoldAction = 'idle' | 'holding' | 'tap' | 'open_wheel' | 'wheel_held' | 'wheel_release'

export function buildLetterWheelItems(
    letters: readonly LetterCount[],
    totalCount: number,
    allLabel: string,
): LetterWheelItem[] {
    const countMap = new Map<string, number>()
    let hasAnyLetters = false
    let sumLetters = 0
    for (let i = 0; i < letters.length; i++) {
        const entry = letters[i]
        countMap.set(entry.letter, entry.count)
        if (entry.count > 0) {
            hasAnyLetters = true
            sumLetters += entry.count
        }
    }

    const items: LetterWheelItem[] = [
        {
            letter: '',
            label: allLabel,
            count: sumLetters > 0 ? sumLetters : totalCount,
            disabled: false,
        },
    ]

    for (let i = 0; i < CATALOG_LETTERS.length; i++) {
        const bucket = CATALOG_LETTERS[i]
        const count = countMap.get(bucket) ?? 0
        items.push({
            letter: bucket,
            label: bucket,
            count,
            disabled: hasAnyLetters && count === 0,
        })
    }

    return items
}

export function letterWheelSlotPosition(
    index: number,
    total: number,
    radiusPx: number,
): { x: number; y: number; angleDeg: number } {
    const safeTotal = total > 0 ? total : 1
    const angleDeg = (index / safeTotal) * 360
    const rad = ((angleDeg - 90) * Math.PI) / 180
    return {
        x: Math.cos(rad) * radiusPx,
        y: Math.sin(rad) * radiusPx,
        angleDeg,
    }
}

export function angleToWheelIndex(
    dx: number,
    dy: number,
    items: readonly LetterWheelItem[],
    deadzone = LETTER_WHEEL_STICK_DEADZONE,
): number {
    if (items.length === 0 || !Number.isFinite(dx) || !Number.isFinite(dy)) {
        return -1
    }
    if (Math.hypot(dx, dy) < deadzone) {
        return -1
    }
    const targetDeg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360
    const total = items.length
    let bestIndex = -1
    let bestDist = Infinity

    for (let i = 0; i < total; i++) {
        if (items[i].disabled) {
            continue
        }
        const slotDeg = (i / total) * 360
        const rawDiff = Math.abs(targetDeg - slotDeg)
        const dist = Math.min(rawDiff, 360 - rawDiff)
        if (dist < bestDist) {
            bestDist = dist
            bestIndex = i
        }
    }

    return bestIndex
}

export function stepWheelIndex(
    currentIndex: number,
    items: readonly LetterWheelItem[],
    delta: -1 | 1,
): number {
    const total = items.length
    if (total === 0) {
        return -1
    }
    const start = currentIndex >= 0 && currentIndex < total ? currentIndex : 0
    for (let step = 1; step <= total; step++) {
        const idx = (start + delta * step + total * 2) % total
        if (!items[idx].disabled) {
            return idx
        }
    }
    return currentIndex
}

export function readRtHold(
    state: RtHoldState,
    held: boolean,
    now: number,
    wheelAvailable: boolean,
): RtHoldAction {
    if (!wheelAvailable) {
        if (held && state.openedWheel) {
            return 'wheel_held'
        }
        const wasOpened = state.openedWheel
        state.downAt = undefined
        state.openedWheel = false
        return wasOpened ? 'wheel_release' : 'idle'
    }

    if (held) {
        if (state.downAt === undefined) {
            state.downAt = now
            state.openedWheel = false
            return 'holding'
        }
        if (state.openedWheel) {
            return 'wheel_held'
        }
        if (now - state.downAt >= LETTER_WHEEL_HOLD_MS) {
            state.openedWheel = true
            return 'open_wheel'
        }
        return 'holding'
    }

    if (state.downAt === undefined) {
        return 'idle'
    }

    const wasOpened = state.openedWheel
    state.downAt = undefined
    state.openedWheel = false
    return wasOpened ? 'wheel_release' : 'tap'
}
