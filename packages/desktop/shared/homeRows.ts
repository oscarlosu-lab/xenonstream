// Console-style Home: which rows are shown, in which order, and what they contain.
// Pure functions only (no Electron / DOM), so they can be unit tested.

import { computeTitleBadges, TitleBadgeSource } from './titleBadges'

export type HomeSection = 'jumpBackIn' | 'pinned' | 'consoles' | 'recentlyAdded' | 'optimized' | 'library'

export interface HomeLayoutInput {
    /** The account can stream from the cloud (header level > 1). */
    xCloudAvailable: boolean
    /** "Classic layout" escape hatch: keep the pre-1.4 consoles-only Home. */
    classicLayout: boolean
    hasPins: boolean
}

/** Max tiles per row, like the console Home (keeps rendering cheap on handhelds). */
export const HOME_ROW_LIMIT = 20

export function homeSections(input: HomeLayoutInput): HomeSection[] {
    if (input.classicLayout || !input.xCloudAvailable) return ['consoles']

    const sections: HomeSection[] = ['jumpBackIn']
    if (input.hasPins) sections.push('pinned')
    sections.push('consoles', 'recentlyAdded', 'optimized', 'library')
    return sections
}

/** The first section that has something to focus gets the initial focus. */
export function initialFocusSection(sections: readonly HomeSection[], counts: Partial<Record<HomeSection, number>>): HomeSection | undefined {
    return sections.find((section) => (counts[section] ?? 0) > 0)
}

/** Keeps a row free of titles already shown higher up, and caps its length. */
export function takeUnseen(titleIds: readonly unknown[], seen: Set<string>, limit = HOME_ROW_LIMIT): string[] {
    const out: string[] = []
    for (const id of titleIds) {
        if (out.length >= limit) break
        if (typeof id !== 'string' || id === '' || seen.has(id)) continue
        seen.add(id)
        out.push(id)
    }
    return out
}

export interface OptimizedCandidate extends TitleBadgeSource {
    titleId: string
    releaseDate?: unknown
}

function releaseTime(value: unknown): number {
    const time = typeof value === 'string' ? Date.parse(value) : NaN
    return Number.isFinite(time) ? time : 0
}

/** Playable titles optimized for Xbox Series X|S, newest release first. */
export function selectOptimizedTitles(candidates: readonly OptimizedCandidate[], limit = HOME_ROW_LIMIT): string[] {
    return candidates
        .filter((title) => title.hasEntitlement === true && computeTitleBadges(title).includes('series'))
        .sort((a, b) => releaseTime(b.releaseDate) - releaseTime(a.releaseDate))
        .slice(0, limit)
        .map((title) => title.titleId)
}
