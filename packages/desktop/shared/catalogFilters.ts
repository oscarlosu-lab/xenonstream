// Catalog browsing helpers shared by the main process (filtering) and the renderer (UI state).
// Pure functions only, so they can be unit tested without Electron.

import type { ConsoleGeneration } from './titleBadges'

export type OwnershipFilter = 'all' | 'playable' | 'gamepass' | 'free' | 'owned'

/**
 * Whether XenonStream can tell a purchased title apart from a subscription-only title.
 *
 * TODO(owned-only): keep this `false` until a reliable per-user signal is confirmed.
 * Investigation result:
 * - The Game Pass catalog (`catalog.gamepass.com /v3/products`) is the same for every user and lists the
 *   subscription offerings (XGPU, CLOUDGAMING, ...) for almost every cloud title, so it cannot describe ownership.
 * - The xCloud `getTitles()` record only exposes `hasEntitlement` / `isFreeInStore` as booleans; it does not say
 *   whether the entitlement came from a purchase or from the subscription. Its `programs` / `userPrograms` /
 *   `userSubscriptions` fields are untyped and unverified, so deriving "owned" from them would be a guess.
 * Until then the "Owned only" option is hidden and only All / Playable are offered.
 */
export const OWNED_ONLY_SIGNAL_AVAILABLE = false

export const OWNERSHIP_FILTERS: readonly OwnershipFilter[] = ['all', 'playable', 'gamepass', 'free', 'owned']

export function availableOwnershipFilters(ownedSignalAvailable = OWNED_ONLY_SIGNAL_AVAILABLE): OwnershipFilter[] {
    return OWNERSHIP_FILTERS.filter((mode) => mode !== 'owned' || ownedSignalAvailable)
}

export function normalizeOwnershipFilter(value: unknown, ownedSignalAvailable = OWNED_ONLY_SIGNAL_AVAILABLE): OwnershipFilter {
    const allowed = availableOwnershipFilters(ownedSignalAvailable)
    if (typeof value === 'string' && (allowed as string[]).includes(value)) {
        return value as OwnershipFilter
    }
    return 'playable'
}

export interface CatalogTitleLike {
    titleId: string
    hasEntitlement?: boolean
    isOwned?: boolean
    /** Listed in at least one Game Pass offering (catalog data, same for every user). */
    inGamePass?: boolean
    /** Free to play in the Store. */
    isFreeInStore?: boolean
    categories?: readonly string[]
    name?: string
    /** Raw `OriginalReleaseDate` of the Store catalog. */
    releaseDate?: unknown
    /** Console version of the game (see `consoleGeneration`). */
    generation?: ConsoleGeneration
}

export type CatalogSort = 'default' | 'newest' | 'name'
export type CatalogGeneration = 'any' | ConsoleGeneration

export function normalizeCatalogGeneration(value: unknown): CatalogGeneration {
    return value === 'series' || value === 'one' ? value : 'any'
}

export function normalizeCatalogSort(value: unknown): CatalogSort {
    return value === 'newest' || value === 'name' ? value : 'default'
}

export interface CatalogFilter {
    category?: string
    ownership?: OwnershipFilter
    query?: string
    sort?: CatalogSort
    generation?: CatalogGeneration
}

export interface CategoryCount {
    name: string
    count: number
}

/** Trim, drop empty and non-string values, and de-duplicate the raw `Categories` field. */
export function normalizeCategories(raw: unknown): string[] {
    if (!Array.isArray(raw)) {
        return []
    }
    const result: string[] = []
    const seen = new Set<string>()
    for (const value of raw) {
        if (typeof value !== 'string') {
            continue
        }
        const trimmed = value.trim().replace(/\s+/g, ' ')
        const key = trimmed.toLowerCase()
        if (trimmed === '' || seen.has(key)) {
            continue
        }
        seen.add(key)
        result.push(trimmed)
    }
    return result
}

/** Stable slug: lowercase, `&` becomes `and`, any other run of non-alphanumerics becomes `-`. */
export function categorySlug(name: string): string {
    return String(name || '')
        .toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
}

export function categoryI18nKey(name: string): string {
    return 'catalog.category.' + categorySlug(name)
}

/** Slugs of the categories observed in the Game Pass catalog; each one has a translation key. */
export const KNOWN_CATEGORY_SLUGS: readonly string[] = [
    'action-and-adventure',
    'role-playing',
    'simulation',
    'family-and-kids',
    'shooter',
    'strategy',
    'other',
    'puzzle-and-trivia',
    'platformer',
    'classics',
    'sports',
    'racing-and-flying',
    'fighting',
    'card-and-board',
    'music',
    'educational',
    'multi-player-online-battle-arena',
    'word',
    'casino',
    'tools',
]

type Translate = (key: string, options?: { defaultValue?: string }) => string

/** Localized label for a category, falling back to the raw English string for unknown categories. */
export function categoryLabel(name: string, t: Translate): string {
    if (!KNOWN_CATEGORY_SLUGS.includes(categorySlug(name))) {
        return name
    }
    const key = categoryI18nKey(name)
    const translated = t(key, { defaultValue: name })
    return translated && translated !== key ? translated : name
}

/** Case- and accent-insensitive normalisation (NFD, diacritics stripped). */
const APOSTROPHES = /['\u2018\u2019\u02bc`\u00b4]/g
// Built at runtime: the renderer compiles to ES5, which cannot parse Unicode property escapes.
const NON_WORD = new RegExp('[^\\p{L}\\p{N}\\s]+', 'gu')

export function normalizeSearchText(value: string): string {
    return String(value || '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        // Apostrophes join the word ("assassin's" -> "assassins"); any other punctuation separates words.
        .replace(APOSTROPHES, '')
        .replace(NON_WORD, ' ')
        .replace(/\s+/g, ' ')
        .trim()
}

export function searchWords(query: string): string[] {
    return normalizeSearchText(query).split(/\s+/).filter((word) => word.length > 0)
}

/** Every word of the query must appear (as a substring) in the title name. Empty queries match everything. */
export function matchesSearch(name: string | undefined, query: string): boolean {
    const words = searchWords(query)
    if (words.length === 0) {
        return true
    }
    if (!name) {
        return false
    }
    const haystack = normalizeSearchText(name)
    return words.every((word) => haystack.includes(word))
}

export function matchesOwnership(title: CatalogTitleLike, ownership: OwnershipFilter = 'all'): boolean {
    if (ownership === 'playable') {
        return title.hasEntitlement === true
    }
    if (ownership === 'gamepass') {
        return title.inGamePass === true
    }
    if (ownership === 'free') {
        return title.isFreeInStore === true
    }
    if (ownership === 'owned') {
        return title.hasEntitlement === true && title.isOwned === true
    }
    return true
}

export function matchesCategory(title: CatalogTitleLike, category?: string): boolean {
    if (!category) {
        return true
    }
    const wanted = category.toLowerCase()
    return (title.categories || []).some((value) => value.toLowerCase() === wanted)
}

const MAX_UPCOMING_MS = 366 * 24 * 3600 * 1000

/**
 * Release time in ms, or 0 when unknown. The Store uses placeholder dates (years 2799 and 9998) for titles without a
 * real one, including games that came out years ago, so anything more than a year ahead counts as unknown.
 */
export function releaseTime(value: unknown, nowMs = Date.now()): number {
    const time = typeof value === 'string' ? Date.parse(value) : NaN
    return Number.isFinite(time) && time <= nowMs + MAX_UPCOMING_MS ? time : 0
}

/** Newest release first. Titles without a known date go last; ties keep the catalog order. */
export function sortByNewestRelease<T extends { releaseDate?: unknown }>(titles: readonly T[], nowMs = Date.now()): T[] {
    return titles
        .map((title) => ({ title, time: releaseTime(title.releaseDate, nowMs) }))
        .sort((a, b) => b.time - a.time)
        .map((entry) => entry.title)
}

const nameOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** A to Z, ignoring accents, case and leading punctuation. Titles without a name go last. */
export function sortByName<T extends { name?: string }>(titles: readonly T[]): T[] {
    return titles
        .map((title) => ({ title, key: normalizeSearchText(title.name ?? '') }))
        .sort((a, b) => (a.key === '' ? 1 : 0) - (b.key === '' ? 1 : 0) || nameOrder.compare(a.key, b.key))
        .map((entry) => entry.title)
}

/** Category, ownership, console version and name search combine with AND. */
export function filterCatalogTitles<T extends CatalogTitleLike>(titles: readonly T[], filter: CatalogFilter = {}): T[] {
    const ownership = filter.ownership ?? 'all'
    const query = filter.query ?? ''
    const generation = filter.generation ?? 'any'
    const matches = titles.filter((title) => matchesOwnership(title, ownership)
        && matchesCategory(title, filter.category)
        && (generation === 'any' || title.generation === generation)
        && matchesSearch(title.name, query))
    if (filter.sort === 'newest') return sortByNewestRelease(matches)
    return filter.sort === 'name' ? sortByName(matches) : matches
}

/** Categories present in the given titles, sorted by title count (descending), then by name. */
export function buildCategoryCounts(titles: readonly CatalogTitleLike[]): CategoryCount[] {
    const counts = new Map<string, number>()
    for (const title of titles) {
        for (const name of title.categories || []) {
            counts.set(name, (counts.get(name) || 0) + 1)
        }
    }
    return Array.from(counts.entries())
        .filter(([, count]) => count > 0)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

/**
 * Next category when cycling with LB / RB (library tabs). `''` stands for "All" and is the first entry; cycling wraps around.
 */
export function cycleCategory(categories: readonly string[], current: string, step: -1 | 1): string {
    const entries = ['', ...categories]
    const index = entries.indexOf(current)
    const start = index === -1 ? 0 : index
    return entries[(start + step + entries.length) % entries.length]
}

/** Key of the library grid: any filter change remounts the grid, which scrolls back to the top. */
export function catalogGridKey(filter: CatalogFilter): string {
    return ['library', (filter.query || '').trim(), filter.category || '', filter.ownership || 'all', filter.sort || 'default', filter.generation || 'any'].join('_')
}
