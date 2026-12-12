// Small console-style badges shown on title tiles and the game page.
// Pure functions only (no Electron / DOM), so they can be unit tested.

export type TitleBadge = 'series' | 'one' | 'gamepass' | 'free' | 'owned' | 'kbm'

/** Display order, most useful first. */
export const TITLE_BADGE_ORDER: readonly TitleBadge[] = ['owned', 'gamepass', 'free', 'series', 'one', 'kbm']

export interface TitleBadgeSource {
    hasEntitlement?: boolean
    isFreeInStore?: boolean
    catalogDetails?: {
        Attributes?: unknown
        AvailablePlatforms?: unknown
        PassMetadataByPassProductId?: unknown
        AnonymousPrice?: unknown
    } | null
}

function attributeNames(raw: unknown): Set<string> {
    const names = new Set<string>()
    if (!Array.isArray(raw)) return names
    for (const item of raw) {
        const name = item && typeof item === 'object' ? (item as { Name?: unknown }).Name : undefined
        if (typeof name === 'string') names.add(name)
    }
    return names
}

function parseDate(value: unknown, fallback: number): number {
    if (typeof value !== 'string' || value === '') return fallback
    const time = Date.parse(value)
    return Number.isNaN(time) ? fallback : time
}

/**
 * True when the catalog lists the title in a Game Pass offering that is active now. The catalog keeps
 * titles that already left Game Pass (their `ExitDateUTC` is in the past) and lists announced ones
 * before their `EntryDateUTC`: both are not playable through Game Pass, so they do not count.
 */
export function isInGamePass(source: TitleBadgeSource, now: number = Date.now()): boolean {
    const meta = source.catalogDetails?.PassMetadataByPassProductId
    if (!meta || typeof meta !== 'object') return false
    return Object.values(meta as Record<string, unknown>).some((entry) => {
        const dates = entry && typeof entry === 'object' ? entry as { EntryDateUTC?: unknown, ExitDateUTC?: unknown } : {}
        return parseDate(dates.EntryDateUTC, -Infinity) <= now && now < parseDate(dates.ExitDateUTC, Infinity)
    })
}

/**
 * Free-to-play: xCloud's own flag, or a store price of exactly 0. Many accounts get `isFreeInStore`
 * false for every title, so the catalog price is the signal that actually works.
 */
export function isFreeToPlay(source: TitleBadgeSource): boolean {
    if (source.isFreeInStore === true) return true
    const price = source.catalogDetails?.AnonymousPrice
    const msrp = price && typeof price === 'object' ? (price as { MSRP?: unknown }).MSRP : undefined
    const value = msrp && typeof msrp === 'object' ? (msrp as { value?: unknown }).value : undefined
    return value === 0
}

export type ConsoleGeneration = 'series' | 'one'

/**
 * The console version of the game: Series X|S when it is optimized for it or does not run on Xbox One at all,
 * Xbox One when that is the version that runs. Undefined when the catalog does not say.
 */
export function consoleGeneration(source: TitleBadgeSource | null | undefined): ConsoleGeneration | undefined {
    const badges = computeTitleBadges(source)
    if (badges.includes('series')) return 'series'
    if (badges.includes('one')) return 'one'
    const platforms = source?.catalogDetails?.AvailablePlatforms
    return Array.isArray(platforms) && platforms.includes('XboxSeriesX') ? 'series' : undefined
}

/** Badges of a tile: how the user has the game and its console version. Two fit at 140 px. */
export function compactTitleBadges(source: TitleBadgeSource | null | undefined): TitleBadge[] {
    const access = computeTitleBadges(source).filter((badge) => badge === 'owned' || badge === 'gamepass' || badge === 'free')
    const generation = consoleGeneration(source)
    return generation ? [...access.slice(0, 1), generation] : access.slice(0, 2)
}

/**
 * Approximate "owned" (purchased) signal: the user can play it, it is not free-to-play and it is not
 * part of Game Pass. A Game Pass title the user also bought shows as Game Pass, which is acceptable.
 */
export function isOwnedApprox(source: TitleBadgeSource): boolean {
    return source.hasEntitlement === true && !isFreeToPlay(source) && !isInGamePass(source)
}

export function computeTitleBadges(source: TitleBadgeSource | null | undefined): TitleBadge[] {
    if (!source) return []
    const found = new Set<TitleBadge>()
    const attributes = attributeNames(source.catalogDetails?.Attributes)
    const platforms = Array.isArray(source.catalogDetails?.AvailablePlatforms)
        ? (source.catalogDetails?.AvailablePlatforms as unknown[]).filter((p): p is string => typeof p === 'string')
        : []

    if (isOwnedApprox(source)) found.add('owned')
    if (isInGamePass(source)) found.add('gamepass')
    if (isFreeToPlay(source)) found.add('free')
    if (attributes.has('ConsoleGen9Optimized')) found.add('series')
    if (platforms.indexOf('XboxOne') !== -1) found.add('one')
    if (attributes.has('ConsoleKeyboardMouse')) found.add('kbm')

    return TITLE_BADGE_ORDER.filter((badge) => found.has(badge))
}
