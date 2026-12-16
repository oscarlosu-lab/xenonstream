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
    /** Latest active Game Pass `EntryDateUTC` from `PassMetadataByPassProductId`. */
    addedDate?: unknown
    /** Position in Game Pass "Recently added" SIGL feed (0 = newest). */
    recentlyAddedRank?: number
    /** Position in account "Recently played" list (0 = most recent). */
    recentRank?: number
    /** Console version of the game (see `consoleGeneration`). */
    generation?: ConsoleGeneration
    /** Raw catalog `Attributes[].Name` strings. */
    attributes?: readonly string[]
    /** Native keyboard & mouse support (catalog attribute or SIGL feed). */
    supportsKbm?: boolean
    /** Controller support (defaults to true unless `supportedInputTypes` explicitly excludes it). */
    supportsController?: boolean
}

export type CatalogSort = 'default' | 'name' | 'name_desc' | 'recently_added' | 'newest' | 'recent'
export const CATALOG_SORTS: readonly CatalogSort[] = ['default', 'recently_added', 'name', 'name_desc', 'newest', 'recent']
export type CatalogGeneration = 'any' | ConsoleGeneration

export const CATALOG_LETTERS = [
    '#', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M',
    'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z',
] as const
export type CatalogLetterBucket = typeof CATALOG_LETTERS[number]
export type CatalogLetter = '' | CatalogLetterBucket

export interface LetterCount {
    letter: CatalogLetterBucket
    count: number
}

export interface LetterGroup {
    letter: CatalogLetterBucket
    startIndex: number
    count: number
}

export type CatalogInputFilter = 'any' | 'controller' | 'kbm'

export const CATALOG_PLAYER_MODES = [
    'single-player',
    'online-coop',
    'local-coop',
    'cross-platform-coop',
    'online-multiplayer',
    'local-multiplayer',
    'cross-platform-multiplayer',
    'split-screen',
] as const
export type CatalogPlayerMode = typeof CATALOG_PLAYER_MODES[number]

export const PLAYER_MODE_ATTRIBUTE: Record<CatalogPlayerMode, string> = {
    'single-player': 'SinglePlayer',
    'online-coop': 'XblOnlineCoop',
    'local-coop': 'XblLocalCoop',
    'cross-platform-coop': 'XblCrossPlatformCoop',
    'online-multiplayer': 'XblOnlineMultiPlayer',
    'local-multiplayer': 'XblLocalMultiPlayer',
    'cross-platform-multiplayer': 'XblCrossPlatformMultiPlayer',
    'split-screen': 'SharedSplitScreen',
}

export const CATALOG_FEATURES = [
    '4k',
    'fps60',
    'fps120',
    'hdr',
    'ray-tracing',
    'play-anywhere',
    'cloud-saves',
] as const
export type CatalogFeature = typeof CATALOG_FEATURES[number]

export const FEATURE_ATTRIBUTE: Record<CatalogFeature, string> = {
    '4k': 'Capability4k',
    fps60: '60fps',
    fps120: '120fps',
    hdr: 'CapabilityHDR',
    'ray-tracing': 'RayTracing',
    'play-anywhere': 'XPA',
    'cloud-saves': 'XblCloudSaves',
}

export function normalizeCatalogGeneration(value: unknown): CatalogGeneration {
    return value === 'series' || value === 'one' ? value : 'any'
}

export function normalizeCatalogSort(value: unknown): CatalogSort {
    return typeof value === 'string' && (CATALOG_SORTS as readonly string[]).includes(value)
        ? (value as CatalogSort)
        : 'default'
}

export function normalizeCatalogLetter(value: unknown): CatalogLetter {
    if (typeof value !== 'string') return ''
    const upper = value.trim().toUpperCase()
    return (CATALOG_LETTERS as readonly string[]).includes(upper) ? (upper as CatalogLetterBucket) : ''
}

export function normalizeCatalogInput(value: unknown): CatalogInputFilter {
    return value === 'controller' || value === 'kbm' ? value : 'any'
}

export function normalizePlayerModes(value: unknown): CatalogPlayerMode[] {
    if (!Array.isArray(value)) return []
    const selected = new Set(value.filter((v): v is CatalogPlayerMode => typeof v === 'string' && (CATALOG_PLAYER_MODES as readonly string[]).includes(v)))
    return CATALOG_PLAYER_MODES.filter((mode) => selected.has(mode))
}

export function normalizeFeatures(value: unknown): CatalogFeature[] {
    if (!Array.isArray(value)) return []
    const selected = new Set(value.filter((v): v is CatalogFeature => typeof v === 'string' && (CATALOG_FEATURES as readonly string[]).includes(v)))
    return CATALOG_FEATURES.filter((feat) => selected.has(feat))
}

export interface CatalogFilter {
    category?: string
    ownership?: OwnershipFilter
    query?: string
    sort?: CatalogSort
    generation?: CatalogGeneration
    letter?: CatalogLetter
    input?: CatalogInputFilter
    players?: readonly CatalogPlayerMode[]
    features?: readonly CatalogFeature[]
}

export function activeAdvancedFilterCount(
    filter: Pick<CatalogFilter, 'generation' | 'input' | 'players' | 'features'>,
): number {
    return (normalizeCatalogGeneration(filter.generation) !== 'any' ? 1 : 0)
        + (normalizeCatalogInput(filter.input) !== 'any' ? 1 : 0)
        + normalizePlayerModes(filter.players).length
        + normalizeFeatures(filter.features).length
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

export function extractCatalogAttributes(catalogDetails: unknown): string[] {
    if (!catalogDetails || typeof catalogDetails !== 'object') return []
    const raw = (catalogDetails as { Attributes?: unknown }).Attributes
    if (!Array.isArray(raw)) return []
    const result: string[] = []
    for (const item of raw) {
        const name = item && typeof item === 'object' ? (item as { Name?: unknown }).Name : undefined
        if (typeof name === 'string' && name !== '') {
            result.push(name)
        }
    }
    return result
}

export function extractAddedDate(catalogDetails: unknown, nowMs = Date.now()): string | undefined {
    if (!catalogDetails || typeof catalogDetails !== 'object') return undefined
    const meta = (catalogDetails as { PassMetadataByPassProductId?: unknown }).PassMetadataByPassProductId
    if (!meta || typeof meta !== 'object') return undefined
    let bestStr: string | undefined
    let bestTime = 0
    for (const entry of Object.values(meta as Record<string, unknown>)) {
        if (!entry || typeof entry !== 'object') continue
        const { EntryDateUTC, ExitDateUTC } = entry as { EntryDateUTC?: unknown; ExitDateUTC?: unknown }
        if (typeof ExitDateUTC === 'string' && ExitDateUTC !== '') {
            const exitTime = Date.parse(ExitDateUTC)
            if (Number.isFinite(exitTime) && exitTime <= nowMs) {
                continue
            }
        }
        const entryTime = releaseTime(EntryDateUTC, nowMs)
        if (entryTime > bestTime) {
            bestTime = entryTime
            bestStr = EntryDateUTC as string
        }
    }
    return bestStr
}

export function titleInitialLetter(name: string | undefined): CatalogLetter {
    const normalized = normalizeSearchText(name ?? '')
    if (normalized === '') return ''
    const first = normalized[0]
    return /^[a-z]$/.test(first) ? (first.toUpperCase() as CatalogLetterBucket) : '#'
}

export function matchesLetter(title: CatalogTitleLike, letter?: CatalogLetter): boolean {
    const normalized = normalizeCatalogLetter(letter)
    if (!normalized) return true
    return titleInitialLetter(title.name) === normalized
}

export function matchesInput(title: CatalogTitleLike, input: CatalogInputFilter = 'any'): boolean {
    if (input === 'any') return true
    if (input === 'kbm') {
        return title.supportsKbm === true || (title.attributes || []).includes('ConsoleKeyboardMouse')
    }
    return title.supportsController !== false
}

export function matchesPlayerModes(title: CatalogTitleLike, modes?: readonly CatalogPlayerMode[]): boolean {
    const normalized = normalizePlayerModes(modes)
    if (normalized.length === 0) return true
    const attrs = new Set(title.attributes || [])
    return normalized.every((mode) => attrs.has(PLAYER_MODE_ATTRIBUTE[mode]))
}

export function matchesFeatures(title: CatalogTitleLike, features?: readonly CatalogFeature[]): boolean {
    const normalized = normalizeFeatures(features)
    if (normalized.length === 0) return true
    const attrs = new Set(title.attributes || [])
    return normalized.every((feat) => attrs.has(FEATURE_ATTRIBUTE[feat]))
}

/** A to Z, ignoring accents, case and leading punctuation. Titles without a name go last. */
export function sortByName<T extends { name?: string }>(titles: readonly T[]): T[] {
    return titles
        .map((title) => ({ title, key: normalizeSearchText(title.name ?? '') }))
        .sort((a, b) => (a.key === '' ? 1 : 0) - (b.key === '' ? 1 : 0) || nameOrder.compare(a.key, b.key))
        .map((entry) => entry.title)
}

/** Z to A, ignoring accents, case and leading punctuation. Titles without a name go last. */
export function sortByNameDesc<T extends { name?: string }>(titles: readonly T[]): T[] {
    return titles
        .map((title) => ({ title, key: normalizeSearchText(title.name ?? '') }))
        .sort((a, b) => (a.key === '' ? 1 : 0) - (b.key === '' ? 1 : 0) || nameOrder.compare(b.key, a.key))
        .map((entry) => entry.title)
}

/**
 * Recently added to Game Pass / library: Game Pass SIGL feed order first, then latest active `EntryDateUTC`,
 * then newest `releaseDate`, keeping remaining titles in catalog order.
 */
export function sortByRecentlyAdded<T extends { recentlyAddedRank?: number; addedDate?: unknown; releaseDate?: unknown }>(
    titles: readonly T[],
    nowMs = Date.now(),
): T[] {
    return titles
        .map((title, index) => {
            const rank = typeof title.recentlyAddedRank === 'number' && Number.isFinite(title.recentlyAddedRank) && title.recentlyAddedRank >= 0
                ? title.recentlyAddedRank
                : Infinity
            const added = releaseTime(title.addedDate, nowMs)
            const released = releaseTime(title.releaseDate, nowMs)
            return { title, index, rank, added, released }
        })
        .sort((a, b) => {
            if (a.rank !== b.rank) return a.rank - b.rank
            if (a.added !== b.added) return b.added - a.added
            if (a.released !== b.released) return b.released - a.released
            return a.index - b.index
        })
        .map((entry) => entry.title)
}

/** Most recently played first, keeping unplayed titles in catalog order. */
export function sortByRecentlyPlayed<T extends { recentRank?: number }>(titles: readonly T[]): T[] {
    return titles
        .map((title, index) => {
            const rank = typeof title.recentRank === 'number' && Number.isFinite(title.recentRank) && title.recentRank >= 0
                ? title.recentRank
                : Infinity
            return { title, index, rank }
        })
        .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.index - b.index))
        .map((entry) => entry.title)
}

/** Category, ownership, console version, letter, input, players, features and name search combine with AND. */
export function filterCatalogTitles<T extends CatalogTitleLike>(titles: readonly T[], filter: CatalogFilter = {}): T[] {
    const ownership = filter.ownership ?? 'all'
    const query = filter.query ?? ''
    const generation = normalizeCatalogGeneration(filter.generation)
    const letter = normalizeCatalogLetter(filter.letter)
    const input = normalizeCatalogInput(filter.input)
    const players = normalizePlayerModes(filter.players)
    const features = normalizeFeatures(filter.features)
    const matches = titles.filter((title) => matchesOwnership(title, ownership)
        && matchesCategory(title, filter.category)
        && (generation === 'any' || title.generation === generation)
        && matchesLetter(title, letter)
        && matchesInput(title, input)
        && matchesPlayerModes(title, players)
        && matchesFeatures(title, features)
        && matchesSearch(title.name, query))

    const sort = normalizeCatalogSort(filter.sort)
    if (sort === 'newest') return sortByNewestRelease(matches)
    if (sort === 'recently_added') return sortByRecentlyAdded(matches)
    if (sort === 'recent') return sortByRecentlyPlayed(matches)
    if (sort === 'name') return sortByName(matches)
    if (sort === 'name_desc') return sortByNameDesc(matches)
    return matches
}

/** Count of titles per initial letter (`#`, `A`..`Z`). */
export function buildLetterCounts(titles: readonly CatalogTitleLike[]): LetterCount[] {
    const counts = new Map<CatalogLetterBucket, number>()
    for (const letter of CATALOG_LETTERS) {
        counts.set(letter, 0)
    }
    for (const title of titles) {
        const letter = titleInitialLetter(title.name)
        if (letter) {
            counts.set(letter, (counts.get(letter) || 0) + 1)
        }
    }
    return CATALOG_LETTERS.map((letter) => ({ letter, count: counts.get(letter) || 0 }))
}

/** Contiguous letter sections in an already-sorted title list (used for Xbox-style A–Z headers). */
export function buildLetterGroups(titles: readonly CatalogTitleLike[]): LetterGroup[] {
    const groups: LetterGroup[] = []
    for (let i = 0; i < titles.length; i++) {
        const letter = titleInitialLetter(titles[i].name)
        if (!letter) continue
        const last = groups[groups.length - 1]
        if (last && last.letter === letter) {
            last.count += 1
        } else {
            groups.push({ letter, startIndex: i, count: 1 })
        }
    }
    return groups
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
    return [
        'library',
        (filter.query || '').trim(),
        filter.category || '',
        filter.ownership || 'all',
        filter.sort || 'default',
        filter.generation || 'any',
        normalizeCatalogLetter(filter.letter),
        normalizeCatalogInput(filter.input),
        normalizePlayerModes(filter.players).join(','),
        normalizeFeatures(filter.features).join(','),
    ].join('_')
}
