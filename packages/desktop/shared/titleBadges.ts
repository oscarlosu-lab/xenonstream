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

/** True when the catalog lists the title in at least one Game Pass offering. */
export function isInGamePass(source: TitleBadgeSource): boolean {
    const meta = source.catalogDetails?.PassMetadataByPassProductId
    return Boolean(meta && typeof meta === 'object' && Object.keys(meta as object).length > 0)
}

/**
 * Approximate "owned" (purchased) signal: the user can play it, it is not free-to-play and it is not
 * part of Game Pass. A Game Pass title the user also bought shows as Game Pass, which is acceptable.
 */
export function isOwnedApprox(source: TitleBadgeSource): boolean {
    return source.hasEntitlement === true && source.isFreeInStore !== true && !isInGamePass(source)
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
    if (source.isFreeInStore === true) found.add('free')
    if (attributes.has('ConsoleGen9Optimized')) found.add('series')
    if (platforms.indexOf('XboxOne') !== -1) found.add('one')
    if (attributes.has('ConsoleKeyboardMouse')) found.add('kbm')

    return TITLE_BADGE_ORDER.filter((badge) => found.has(badge))
}
