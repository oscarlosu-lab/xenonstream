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
    activeAdvancedFilterCount,
    buildLetterCounts,
    buildLetterGroups,
    extractAddedDate,
    filterCatalogTitles,
    normalizeCatalogGeneration,
    normalizeCatalogLetter,
    normalizeCatalogSort,
    sortByName,
    sortByNameDesc,
    sortByRecentlyAdded,
    sortByRecentlyPlayed,
    titleInitialLetter,
} from '../../shared/catalogFilters'
import TitleManager, { Title } from '../../main/helpers/titlemanager'
import { compactTitleBadges, consoleGeneration } from '../../shared/titleBadges'

const source = (platforms: string[], attributes: string[] = [], extra: object = {}): any => ({
    catalogDetails: { AvailablePlatforms: platforms, Attributes: attributes.map((Name) => ({ Name })), ...extra },
})

describe('console version of a game', () => {
    test('optimized wins, then Xbox One, then Series only', () => {
        expect(consoleGeneration(source(['XboxOne', 'XboxSeriesX'], ['ConsoleGen9Optimized']))).toBe('series')
        expect(consoleGeneration(source(['XboxOne', 'XboxSeriesX']))).toBe('one')
        expect(consoleGeneration(source(['XboxSeriesX']))).toBe('series')
        expect(consoleGeneration(source(['PC']))).toBeUndefined()
        expect(consoleGeneration(undefined)).toBeUndefined()
        expect(consoleGeneration({ catalogDetails: { AvailablePlatforms: null } } as any)).toBeUndefined()
    })

    test('a tile shows the version next to the access badge, two at most', () => {
        const one = compactTitleBadges(source(['XboxOne']))
        const series = compactTitleBadges(source(['XboxOne'], ['ConsoleGen9Optimized', 'ConsoleKeyboardMouse']))
        expect(one[one.length - 1]).toBe('one')
        expect(series[series.length - 1]).toBe('series')
        expect(series).not.toContain('one')
        expect(series).not.toContain('kbm')
        expect(series.length).toBeLessThanOrEqual(2)
        // Free and in Game Pass: the version still has its place
        const both = compactTitleBadges(source(['XboxOne'], [], { IsFreeInStore: true, PassMetadataByPassProductId: { x: {} } }))
        expect(both).toHaveLength(2)
        expect(both[1]).toBe('one')
    })
})

describe('library order and console filter', () => {
    const title = (titleId: string, name: string, generation?: 'series' | 'one'): any => ({
        titleId, name, categories: [], hasEntitlement: true, generation,
    })

    test('A to Z ignores accents and case, reads numbers and leaves nameless games last', () => {
        const names = sortByName(['Zelda', '', 'Éclair', 'doom 10', 'Doom 2', 'abzu'].map((name) => ({ name }))).map((entry) => entry.name)
        expect(names).toEqual(['abzu', 'Doom 2', 'doom 10', 'Éclair', 'Zelda', ''])
    })

    test('console filter and order work together', () => {
        const titles = [title('1', 'B', 'one'), title('2', 'C', 'series'), title('3', 'A', 'one'), title('4', 'D')]
        const ids = (filter: object) => filterCatalogTitles(titles, { ownership: 'all', ...filter } as any).map((entry: any) => entry.titleId)
        expect(ids({ generation: 'one', sort: 'name' })).toEqual(['3', '1'])
        expect(ids({ generation: 'series' })).toEqual(['2'])
        expect(ids({ generation: 'any' })).toHaveLength(4)
        expect(ids({})).toEqual(['1', '2', '3', '4'])
    })

    test('unknown values fall back', () => {
        expect(normalizeCatalogSort('name')).toBe('name')
        expect(normalizeCatalogSort('name_desc')).toBe('name_desc')
        expect(normalizeCatalogSort('recently_added')).toBe('recently_added')
        expect(normalizeCatalogSort('recent')).toBe('recent')
        expect(normalizeCatalogSort('zzz')).toBe('default')
        expect(normalizeCatalogGeneration('one')).toBe('one')
        expect(normalizeCatalogGeneration('xbox360')).toBe('any')
        expect(normalizeCatalogLetter(' h ')).toBe('H')
        expect(normalizeCatalogLetter('#')).toBe('#')
        expect(normalizeCatalogLetter('1')).toBe('')
    })
})

describe('Xbox Series library letter bar, sorts and advanced filters', () => {
    const now = Date.parse('2026-12-12T00:00:00Z')

    test('titleInitialLetter normalizes accents, digits and punctuation', () => {
        expect(titleInitialLetter('Éclair')).toBe('E')
        expect(titleInitialLetter('Pokémon Café Remix')).toBe('P')
        expect(titleInitialLetter('33 Immortals')).toBe('#')
        expect(titleInitialLetter('¡Hola!')).toBe('H')
        expect(titleInitialLetter('')).toBe('')
        expect(titleInitialLetter(undefined)).toBe('')
    })

    test('Z to A leaves nameless titles last and builds letter groups', () => {
        const sorted = sortByNameDesc(['Abzu', '', 'Zelda', 'Éclair'].map((name, i) => ({ titleId: String(i), name })))
        expect(sorted.map((item) => item.name)).toEqual(['Zelda', 'Éclair', 'Abzu', ''])

        const az = sortByName(['33 Immortals', 'Abzu', 'Avowed', 'Halo'].map((name, i) => ({ titleId: String(i), name })))
        expect(buildLetterGroups(az)).toEqual([
            { letter: '#', startIndex: 0, count: 1 },
            { letter: 'A', startIndex: 1, count: 2 },
            { letter: 'H', startIndex: 3, count: 1 },
        ])
    })

    test('recently added prioritizes SIGL order, then active EntryDateUTC, then releaseDate', () => {
        const list = [
            { titleId: 'old', releaseDate: '2018-01-01T00:00:00Z' },
            { titleId: 'sigl2', recentlyAddedRank: 1, addedDate: '2026-12-01T00:00:00Z' },
            { titleId: 'sigl1', recentlyAddedRank: 0, addedDate: '2026-11-01T00:00:00Z' },
            { titleId: 'entryNew', addedDate: '2026-12-10T00:00:00Z' },
            { titleId: 'entryOld', addedDate: '2025-05-01T00:00:00Z' },
            { titleId: 'noDates' },
        ]
        expect(sortByRecentlyAdded(list, now).map((t) => t.titleId)).toEqual([
            'sigl1', 'sigl2', 'entryNew', 'entryOld', 'old', 'noDates',
        ])

        expect(extractAddedDate({
            PassMetadataByPassProductId: {
                expired: { EntryDateUTC: '2026-12-11T00:00:00Z', ExitDateUTC: '2026-12-01T00:00:00Z' },
                activeOlder: { EntryDateUTC: '2025-01-01T00:00:00Z' },
                activeNewer: { EntryDateUTC: '2026-12-05T00:00:00Z', ExitDateUTC: '2099-01-01T00:00:00Z' },
            },
        }, now)).toBe('2026-12-05T00:00:00Z')
    })

    test('recently played puts recentRank first in play order', () => {
        const list = [
            { titleId: 'c' },
            { titleId: 'b', recentRank: 1 },
            { titleId: 'a', recentRank: 0 },
        ]
        expect(sortByRecentlyPlayed(list).map((t) => t.titleId)).toEqual(['a', 'b', 'c'])
    })

    test('letter, input, player modes and features filter and count properly', () => {
        const items: any[] = [
            { titleId: '1', name: 'Halo Infinite', hasEntitlement: true, attributes: ['SinglePlayer', 'XblOnlineMultiPlayer', 'Capability4k', '120fps'], supportsController: true },
            { titleId: '2', name: 'Hollow Knight', hasEntitlement: true, attributes: ['SinglePlayer', 'XblCloudSaves'], supportsKbm: true, supportsController: true },
            { titleId: '3', name: '33 Immortals', hasEntitlement: true, attributes: ['XblOnlineCoop', 'SharedSplitScreen', 'ConsoleKeyboardMouse'], supportsController: true },
        ]
        expect(filterCatalogTitles(items, { letter: 'H' }).map((t) => t.titleId)).toEqual(['1', '2'])
        expect(filterCatalogTitles(items, { letter: '#' }).map((t) => t.titleId)).toEqual(['3'])
        expect(filterCatalogTitles(items, { input: 'kbm' }).map((t) => t.titleId)).toEqual(['2', '3'])
        expect(filterCatalogTitles(items, { players: ['online-coop', 'split-screen'] }).map((t) => t.titleId)).toEqual(['3'])
        expect(filterCatalogTitles(items, { features: ['4k', 'fps120'] }).map((t) => t.titleId)).toEqual(['1'])
        expect(activeAdvancedFilterCount({ generation: 'series', input: 'kbm', players: ['single-player'], features: ['4k', 'hdr'] })).toBe(5)

        const counts = buildLetterCounts(items)
        expect(counts.find((c) => c.letter === '#')?.count).toBe(1)
        expect(counts.find((c) => c.letter === 'H')?.count).toBe(2)
        expect(counts.find((c) => c.letter === 'Z')?.count).toBe(0)
    })

    test('TitleManager.queryLibrary computes letter counts before letter filter and letter groups in A-Z', () => {
        const manager = new TitleManager({ log: jest.fn() })
        manager._xCloudTitles['T1'] = new Title({ titleId: 'T1', details: { productId: 'P1', hasEntitlement: true } } as any)
        manager._xCloudTitles['T2'] = new Title({ titleId: 'T2', details: { productId: 'P2', hasEntitlement: true } } as any)
        manager._xCloudTitles['T3'] = new Title({ titleId: 'T3', details: { productId: 'P3', hasEntitlement: true } } as any)
        manager.populateTitleInfo({
            P1: { StoreId: 'P1', XCloudTitleId: 'T1', ProductTitle: 'Avowed', Attributes: [{ Name: 'SinglePlayer' }, { Name: 'Capability4k' }] },
            P2: { StoreId: 'P2', XCloudTitleId: 'T2', ProductTitle: 'Halo Infinite', Attributes: [{ Name: 'XblOnlineMultiPlayer' }, { Name: 'ConsoleKeyboardMouse' }] },
            P3: { StoreId: 'P3', XCloudTitleId: 'T3', ProductTitle: '33 Immortals', Attributes: [{ Name: 'XblOnlineCoop' }] },
        } as any)

        const azResult = manager.queryLibrary({ ownership: 'playable', sort: 'name' })
        expect(azResult.titleIds).toEqual(['T3', 'T1', 'T2'])
        expect(azResult.total).toBe(3)
        expect(azResult.letterGroups).toEqual([
            { letter: '#', startIndex: 0, count: 1 },
            { letter: 'A', startIndex: 1, count: 1 },
            { letter: 'H', startIndex: 2, count: 1 },
        ])

        const filteredH = manager.queryLibrary({ ownership: 'playable', sort: 'name', letter: 'H' })
        expect(filteredH.titleIds).toEqual(['T2'])
        expect(filteredH.letterGroups).toEqual([])
        // Letter counts reflect the pre-letter pool so user can click another letter immediately
        expect(filteredH.letters.find((l) => l.letter === 'A')?.count).toBe(1)
        expect(filteredH.letters.find((l) => l.letter === '#')?.count).toBe(1)
    })
})
