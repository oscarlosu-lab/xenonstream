import fs from 'node:fs'
import path from 'node:path'

jest.mock('electron-store', () => ({
    __esModule: true,
    default: jest.fn(() => {
        const data: Record<string, any> = {}
        return {
            get: jest.fn((key: string, def?: any) => (key in data ? data[key] : def)),
            set: jest.fn((key: string, value: any) => {
                data[key] = value
            }),
            delete: jest.fn((key: string) => {
                delete data[key]
            }),
        }
    }),
}))

import {
    availableOwnershipFilters,
    buildCategoryCounts,
    catalogGridKey,
    CatalogTitleLike,
    categoryI18nKey,
    categoryLabel,
    categorySlug,
    cycleCategory,
    filterCatalogTitles,
    KNOWN_CATEGORY_SLUGS,
    matchesSearch,
    releaseTime,
    sortByNewestRelease,
    normalizeCategories,
    normalizeOwnershipFilter,
    normalizeSearchText,
    OWNED_ONLY_SIGNAL_AVAILABLE,
} from '../../shared/catalogFilters'
import TitleManager, { Title } from '../../main/helpers/titlemanager'
import { GAMEPAD_FILTER_EVENT, readNavigationInput } from '../../renderer/lib/use-gamepad-navigation'
import {
    getCatalogSessionState,
    resetCatalogSessionState,
    updateCatalogSessionState,
} from '../../renderer/lib/catalog-session'
import { isSteamSession } from '../../main/helpers/onScreenKeyboard'

const CATALOG: CatalogTitleLike[] = [
    { titleId: 'pokemon', name: 'Pokémon Café Remix', hasEntitlement: true, categories: ['Puzzle & trivia', 'Family & kids'] },
    { titleId: 'halo', name: 'Halo Infinite', hasEntitlement: true, categories: ['Shooter', 'Action & adventure'] },
    { titleId: 'forza', name: 'Forza Horizon 5', hasEntitlement: false, categories: ['Racing & flying'] },
    { titleId: 'gears', name: 'Gears 5', hasEntitlement: false, categories: ['Shooter', 'Action & adventure'] },
    { titleId: 'pending', hasEntitlement: true },
]

function ids(titles: CatalogTitleLike[]): string[] {
    return titles.map((title) => title.titleId)
}

function makePad(pressed: number[], values: Record<number, number> = {}) {
    return {
        connected: true,
        mapping: 'standard',
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, (_, i) => ({
            pressed: pressed.includes(i),
            value: values[i] ?? (pressed.includes(i) ? 1 : 0),
            touched: false,
        })),
    } as unknown as Gamepad
}

function makeManager() {
    const manager = new TitleManager({ log: jest.fn() })
    const raw = [
        { titleId: 'T1', details: { productId: 'P1', hasEntitlement: true } },
        { titleId: 'T2', details: { productId: 'P2', hasEntitlement: false, isFreeInStore: true } },
        { titleId: 'T3', details: { productId: 'P3', hasEntitlement: false } },
        { titleId: 'T4', details: { productId: 'P4', hasEntitlement: true } },
    ]
    for (const item of raw) {
        manager._xCloudTitles[item.titleId] = new Title(item as any)
    }
    manager.populateTitleInfo({
        P1: { StoreId: 'P1', XCloudTitleId: 'T1', ProductTitle: 'Pokémon Café Remix', PassMetadataByPassProductId: { CFQ7TTC0KHS0: { EntryDateUTC: '2024-01-01' } }, Categories: ['Puzzle & trivia', ' Family & kids ', 'Puzzle & trivia'] },
        P2: { StoreId: 'P2', XCloudTitleId: 'T2', ProductTitle: 'Free Racer', Categories: ['Racing & flying'] },
        P3: { StoreId: 'P3', XCloudTitleId: 'T3', ProductTitle: 'Locked Shooter', Categories: ['Shooter'] },
    } as any)
    return manager
}

describe('Catalog ownership filter', () => {
    test('All / Playable / Owned only states', () => {
        const owned: CatalogTitleLike[] = [
            { titleId: 'bought', hasEntitlement: true, isOwned: true },
            { titleId: 'subscription', hasEntitlement: true, isOwned: false },
            { titleId: 'locked', hasEntitlement: false, isOwned: true },
        ]
        expect(ids(filterCatalogTitles(owned, { ownership: 'all' }))).toEqual(['bought', 'subscription', 'locked'])
        expect(ids(filterCatalogTitles(owned, { ownership: 'playable' }))).toEqual(['bought', 'subscription'])
        expect(ids(filterCatalogTitles(owned, { ownership: 'owned' }))).toEqual(['bought'])
    })

    test('isFreeInStore counts as playable in the title manager', () => {
        const manager = makeManager()
        expect(manager.filterTitles({ ownership: 'playable' })).toEqual(['T1', 'T2', 'T4'])
        expect(manager.filterTitles({ ownership: 'all' })).toEqual(['T1', 'T2', 'T3', 'T4'])
        // Legacy onlyEntitled flag keeps working
        expect(manager.filterTitles({ name: '', onlyEntitled: false })).toEqual(['T1', 'T2', 'T3', 'T4'])
        expect(manager.filterTitles({ name: '' })).toEqual(['T1', 'T2', 'T4'])
    })

    test('"Owned only" stays hidden because no reliable purchase signal exists (fallback)', () => {
        // The Game Pass catalog is global (it lists subscription offerings for almost every title) and the xCloud
        // title record only exposes hasEntitlement / isFreeInStore, which do not separate a purchase from the subscription.
        expect(OWNED_ONLY_SIGNAL_AVAILABLE).toBe(false)
        expect(availableOwnershipFilters()).toEqual(['all', 'playable', 'gamepass', 'free'])
        expect(availableOwnershipFilters(true)).toEqual(['all', 'playable', 'gamepass', 'free', 'owned'])
        expect(normalizeOwnershipFilter('owned')).toBe('playable')
        expect(normalizeOwnershipFilter('owned', true)).toBe('owned')
        expect(normalizeOwnershipFilter('bogus')).toBe('playable')

        const manager = makeManager()
        // A request for "owned" falls back to "playable" instead of returning an empty list
        expect(manager.filterTitles({ ownership: 'owned' })).toEqual(['T1', 'T2', 'T4'])
    })
})

describe('Catalog Game Pass and Free filters', () => {
    test('match the catalog flags', () => {
        const titles: CatalogTitleLike[] = [
            { titleId: 'pass', hasEntitlement: true, inGamePass: true },
            { titleId: 'free', hasEntitlement: true, isFreeInStore: true },
            { titleId: 'other', hasEntitlement: false },
        ]
        expect(ids(filterCatalogTitles(titles, { ownership: 'gamepass' }))).toEqual(['pass'])
        expect(ids(filterCatalogTitles(titles, { ownership: 'free' }))).toEqual(['free'])
        expect(normalizeOwnershipFilter('gamepass')).toBe('gamepass')
        expect(normalizeOwnershipFilter('free')).toBe('free')
    })

    test('the title manager reads them from the catalog and the xCloud record', () => {
        const manager = makeManager()
        expect(manager.filterTitles({ ownership: 'gamepass' })).toEqual(['T1'])
        expect(manager.filterTitles({ ownership: 'free' })).toEqual(['T2'])
    })
})

describe('Catalog release order', () => {
    const now = Date.parse('2026-12-12T00:00:00Z')

    test('newest first, with unknown and placeholder dates last in catalog order', () => {
        const titles = [
            { titleId: 'placeholder', releaseDate: '9998-12-30T00:00:00Z' },
            { titleId: 'old', releaseDate: '2010-03-01T00:00:00Z' },
            { titleId: 'missing' },
            { titleId: 'new', releaseDate: '2026-06-11T15:00:00Z' },
            { titleId: 'upcoming', releaseDate: '2027-02-01T00:00:00Z' },
            { titleId: 'broken', releaseDate: 'soon' },
        ]
        expect(ids(sortByNewestRelease(titles, now))).toEqual(['upcoming', 'new', 'old', 'placeholder', 'missing', 'broken'])
        expect(titles[0].titleId).toBe('placeholder')
        expect(releaseTime('2799-01-01T00:00:00Z', now)).toBe(0)
    })

    test('the title manager sorts on request and keeps the catalog order otherwise', () => {
        const manager = makeManager()
        const titles = manager._xCloudTitles as Record<string, Title>
        titles.T1.catalogDetails.OriginalReleaseDate = '2020-01-01T00:00:00Z'
        titles.T2.catalogDetails.OriginalReleaseDate = '2024-01-01T00:00:00Z'
        titles.T3.catalogDetails.OriginalReleaseDate = '9998-12-30T00:00:00Z'
        expect(manager.filterTitles({ ownership: 'all', sort: 'newest' })).toEqual(['T2', 'T1', 'T3', 'T4'])
        expect(manager.filterTitles({ ownership: 'all' })).toEqual(['T1', 'T2', 'T3', 'T4'])
        expect(manager.filterTitles({ ownership: 'all', sort: 'bogus' as any })).toEqual(['T1', 'T2', 'T3', 'T4'])
    })
})

describe('Catalog name search', () => {
    test('ignores accents and case', () => {
        expect(normalizeSearchText('  PoKéMoN  ')).toBe('pokemon')
        expect(matchesSearch('Pokémon Café Remix', 'pokemon')).toBe(true)
        expect(matchesSearch('Pokemon Cafe Remix', 'POKÉMON café')).toBe(true)
        expect(matchesSearch('Halo Infinite', 'HALO')).toBe(true)
    })

    test('apostrophes join words and other punctuation separates them', () => {
        expect(matchesSearch("Assassin's Creed® Chronicles: China", 'assassins creed')).toBe(true)
        expect(matchesSearch('Assassin\u2019s Creed Valhalla', "assassin's valhalla")).toBe(true)
        expect(matchesSearch('Spider-Man', 'spider man')).toBe(true)
        expect(matchesSearch('Spider-Man', 'spider-man')).toBe(true)
        expect(matchesSearch('Tom Clancy\u2019s Rainbow Six\u2122 Siege', 'clancys six siege')).toBe(true)
        expect(normalizeSearchText('Ori: Will.of-the Wisps')).toBe('ori will of the wisps')
        expect(matchesSearch('Spider-Man', 'batman')).toBe(false)
    })

    test('every word must appear (AND)', () => {
        expect(matchesSearch('Forza Horizon 5', 'horizon forza')).toBe(true)
        expect(matchesSearch('Forza Horizon 5', 'forza motorsport')).toBe(false)
        expect(matchesSearch('Gears 5', 'gea 5')).toBe(true)
    })

    test('empty query matches everything, including titles without catalog details', () => {
        expect(matchesSearch(undefined, '')).toBe(true)
        expect(matchesSearch(undefined, '   ')).toBe(true)
        expect(matchesSearch(undefined, 'halo')).toBe(false)
        expect(ids(filterCatalogTitles(CATALOG, { query: '' }))).toEqual(ids(CATALOG))
    })

    test('combines with category and ownership', () => {
        expect(ids(filterCatalogTitles(CATALOG, { query: 'a', category: 'Shooter', ownership: 'all' }))).toEqual(['halo', 'gears'])
        expect(ids(filterCatalogTitles(CATALOG, { query: 'a', category: 'Shooter', ownership: 'playable' }))).toEqual(['halo'])
        expect(ids(filterCatalogTitles(CATALOG, { query: 'pokemon', category: 'Shooter', ownership: 'all' }))).toEqual([])

        const manager = makeManager()
        expect(manager.filterTitles({ name: 'pokemon cafe', category: 'Family & kids', ownership: 'playable' })).toEqual(['T1'])
        expect(manager.filterTitles({ name: 'locked', ownership: 'playable' })).toEqual([])
        expect(manager.filterTitles({ name: 'locked', ownership: 'all' })).toEqual(['T3'])
    })
})

describe('Catalog category extraction', () => {
    test('handles missing, empty, duplicate and whitespace values', () => {
        expect(normalizeCategories(undefined)).toEqual([])
        expect(normalizeCategories(null)).toEqual([])
        expect(normalizeCategories('Shooter')).toEqual([])
        expect(normalizeCategories([])).toEqual([])
        expect(normalizeCategories(['', '   ', null, 42])).toEqual([])
        expect(normalizeCategories([' Shooter ', 'Shooter', 'shooter', 'Role  playing'])).toEqual(['Shooter', 'Role playing'])
    })

    test('categories are exposed on the title sent to the renderer', () => {
        const manager = makeManager()
        expect(manager.findTitle('T1').categories).toEqual(['Puzzle & trivia', 'Family & kids'])
        expect(manager.findTitle('T4').categories).toEqual([])
        const serialised = JSON.parse(JSON.stringify({ ...manager.findTitle('T1') }))
        expect(serialised.categories).toEqual(['Puzzle & trivia', 'Family & kids'])
    })
})

describe('Catalog category filter', () => {
    test('"All" clears the filter', () => {
        expect(ids(filterCatalogTitles(CATALOG, { category: '' }))).toEqual(ids(CATALOG))
        expect(ids(filterCatalogTitles(CATALOG, {}))).toEqual(ids(CATALOG))
    })

    test('single category and multi-category titles', () => {
        expect(ids(filterCatalogTitles(CATALOG, { category: 'Racing & flying' }))).toEqual(['forza'])
        expect(ids(filterCatalogTitles(CATALOG, { category: 'Shooter' }))).toEqual(['halo', 'gears'])
        expect(ids(filterCatalogTitles(CATALOG, { category: 'Action & adventure' }))).toEqual(['halo', 'gears'])
        expect(ids(filterCatalogTitles(CATALOG, { category: 'Family & kids' }))).toEqual(['pokemon'])
    })

    test('unknown category yields nothing and falls back to the raw label', () => {
        expect(filterCatalogTitles(CATALOG, { category: 'Space opera' })).toEqual([])
        const t = (key: string, options?: { defaultValue?: string }) => (key === 'catalog.category.shooter' ? 'Disparos' : options?.defaultValue ?? key)
        expect(categoryLabel('Shooter', t)).toBe('Disparos')
        expect(categoryLabel('Space opera', t)).toBe('Space opera')
        expect(categoryLabel('Space opera', (key) => key)).toBe('Space opera')
    })

    test('orders by count and hides categories with 0 titles', () => {
        expect(buildCategoryCounts(CATALOG)).toEqual([
            { name: 'Action & adventure', count: 2 },
            { name: 'Shooter', count: 2 },
            { name: 'Family & kids', count: 1 },
            { name: 'Puzzle & trivia', count: 1 },
            { name: 'Racing & flying', count: 1 },
        ])
        expect(buildCategoryCounts([])).toEqual([])

        const manager = makeManager()
        // Playable view: "Shooter" (only on the locked T3) disappears
        expect(manager.getCategories({ ownership: 'playable' }).map((entry) => entry.name)).toEqual(['Family & kids', 'Puzzle & trivia', 'Racing & flying'])
        expect(manager.getCategories({ ownership: 'all' }).map((entry) => entry.name)).toContain('Shooter')
    })
})

describe('Catalog category slugs and i18n', () => {
    test('slug generation', () => {
        expect(categorySlug('Action & adventure')).toBe('action-and-adventure')
        expect(categorySlug('Multi-player Online Battle Arena')).toBe('multi-player-online-battle-arena')
        expect(categorySlug('Card & board')).toBe('card-and-board')
        expect(categorySlug('  Role playing ')).toBe('role-playing')
        expect(categoryI18nKey('Racing & flying')).toBe('catalog.category.racing-and-flying')
    })

    test('all 16 locales have the same catalog keys and translate every known category', () => {
        const langDir = path.join(__dirname, '..', '..', 'renderer', 'languages')
        const files = fs.readdirSync(langDir).filter((file) => file.endsWith('.json'))
        expect(files).toHaveLength(16)

        const flatten = (obj: Record<string, any>, prefix = ''): string[] => Object.entries(obj).flatMap(([key, value]) => (
            value && typeof value === 'object' ? flatten(value, `${prefix}${key}.`) : [`${prefix}${key}`]
        ))

        let reference: string[] | undefined
        for (const file of files) {
            const raw = fs.readFileSync(path.join(langDir, file), 'utf8')
            expect(raw.charCodeAt(0)).not.toBe(0xfeff)
            const catalog = JSON.parse(raw).translation.catalog
            expect(catalog).toBeDefined()
            const keys = flatten(catalog).sort()
            if (reference === undefined) {
                reference = keys
            }
            expect(keys).toEqual(reference)
            for (const slug of KNOWN_CATEGORY_SLUGS) {
                expect(typeof catalog.category[slug]).toBe('string')
                expect(catalog.category[slug].trim()).not.toBe('')
            }
            for (const key of ['allCategories', 'noGamesMatch', 'clearFilters', 'previousCategory', 'nextCategory', 'gameCount', 'gameCountOne', 'sortDefault', 'sortRecentlyAdded', 'sortNameDesc', 'sortRelease', 'sortRecent']) {
                expect(catalog[key].trim()).not.toBe('')
            }
            for (const key of ['all', 'playable', 'gamepass', 'free', 'owned', 'label']) {
                expect(catalog.ownership[key].trim()).not.toBe('')
            }
            for (const key of ['label', 'any', 'series', 'one']) {
                expect(catalog.console[key].trim()).not.toBe('')
            }
            for (const key of ['label', 'all', 'filterBy']) {
                expect(catalog.letters[key].trim()).not.toBe('')
            }
            for (const key of ['button', 'close', 'clear']) {
                expect(catalog.filters[key].trim()).not.toBe('')
            }
            for (const key of ['label', 'any', 'controller', 'kbm']) {
                expect(catalog.input[key].trim()).not.toBe('')
            }
            for (const key of ['label', 'single-player', 'online-coop', 'local-coop', 'cross-platform-coop', 'online-multiplayer', 'local-multiplayer', 'cross-platform-multiplayer', 'split-screen']) {
                expect(catalog.players[key].trim()).not.toBe('')
            }
            for (const key of ['label', '4k', 'fps60', 'fps120', 'hdr', 'ray-tracing', 'play-anywhere', 'cloud-saves']) {
                expect(catalog.features[key].trim()).not.toBe('')
            }
        }
    })
})

describe('Catalog gamepad and session behaviour', () => {
    test('LT / RT map to filter cycling without touching LB / RB paging', () => {
        expect(readNavigationInput(makePad([6]))).toBe('filter_prev')
        expect(readNavigationInput(makePad([7]))).toBe('filter_next')
        expect(readNavigationInput(makePad([], { 7: 0.8 }))).toBe('filter_next')
        expect(readNavigationInput(makePad([], { 6: 0.2 }))).toBeUndefined()
        expect(readNavigationInput(makePad([4]))).toBe('page_prev')
        expect(readNavigationInput(makePad([5]))).toBe('page_next')
        expect(GAMEPAD_FILTER_EVENT).toBe('xenonstream:gamepad-filter')
    })

    test('cycling wraps around through "All"', () => {
        const categories = ['Shooter', 'Sports', 'Racing & flying']
        expect(cycleCategory(categories, '', 1)).toBe('Shooter')
        expect(cycleCategory(categories, 'Racing & flying', 1)).toBe('')
        expect(cycleCategory(categories, '', -1)).toBe('Racing & flying')
        expect(cycleCategory(categories, 'Shooter', -1)).toBe('')
        expect(cycleCategory(categories, 'Unknown', 1)).toBe('Shooter')
        expect(cycleCategory([], '', 1)).toBe('')
    })

    test('the page resets when any filter changes', () => {
        const base = catalogGridKey({ query: '', category: '', ownership: 'playable' })
        const next = catalogGridKey({ query: '', category: cycleCategory(['Shooter'], '', 1), ownership: 'playable' })
        expect(next).not.toBe(base)
        expect(catalogGridKey({ query: 'halo', category: '', ownership: 'playable' })).not.toBe(base)
        expect(catalogGridKey({ query: '', category: '', ownership: 'all' })).not.toBe(base)
        expect(catalogGridKey({ query: '', category: '', ownership: 'playable', sort: 'newest' })).not.toBe(base)
        expect(catalogGridKey({ query: '', category: '', ownership: 'playable', sort: 'recently_added' })).not.toBe(base)
        expect(catalogGridKey({ query: '', category: '', ownership: 'playable', generation: 'one' })).not.toBe(base)
        expect(catalogGridKey({ query: '', category: '', ownership: 'playable', letter: 'H' })).not.toBe(base)
        expect(catalogGridKey({ query: '', category: '', ownership: 'playable', input: 'kbm' })).not.toBe(base)
        expect(catalogGridKey({ query: '', category: '', ownership: 'playable', players: ['online-coop'] })).not.toBe(base)
        expect(catalogGridKey({ query: '', category: '', ownership: 'playable', features: ['4k'] })).not.toBe(base)
        expect(catalogGridKey({ query: '  ', category: '', ownership: 'playable' })).toBe(base)
    })

    test('filters persist for the session and default to Playable', () => {
        resetCatalogSessionState()
        expect(getCatalogSessionState()).toEqual({
            category: '',
            ownership: 'playable',
            query: '',
            sort: 'default',
            generation: 'any',
            letter: '',
            input: 'any',
            players: [],
            features: [],
        })
        updateCatalogSessionState({ category: 'Shooter', query: 'halo', letter: 'h' as any, input: 'kbm', players: ['online-coop'], features: ['4k'] })
        expect(getCatalogSessionState()).toEqual({
            category: 'Shooter',
            ownership: 'playable',
            query: 'halo',
            sort: 'default',
            generation: 'any',
            letter: 'H',
            input: 'kbm',
            players: ['online-coop'],
            features: ['4k'],
        })
        updateCatalogSessionState({ ownership: 'owned' })
        expect(getCatalogSessionState().ownership).toBe('playable')
        updateCatalogSessionState({ ownership: 'all' })
        expect(getCatalogSessionState().ownership).toBe('all')
        updateCatalogSessionState({ sort: 'recently_added' })
        expect(getCatalogSessionState().sort).toBe('recently_added')
        updateCatalogSessionState({ sort: 'bogus' as any })
        expect(getCatalogSessionState().sort).toBe('default')
        resetCatalogSessionState()
    })

    test('the Steam on-screen keyboard is only requested inside a Steam session', () => {
        expect(isSteamSession({ SteamDeck: '1' })).toBe(true)
        expect(isSteamSession({ SteamAppId: '123' })).toBe(true)
        expect(isSteamSession({})).toBe(false)
    })
})
