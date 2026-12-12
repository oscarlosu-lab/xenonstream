import { filterCatalogTitles, normalizeCatalogGeneration, normalizeCatalogSort, sortByName } from '../../shared/catalogFilters'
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
        expect(normalizeCatalogSort('zzz')).toBe('default')
        expect(normalizeCatalogGeneration('one')).toBe('one')
        expect(normalizeCatalogGeneration('xbox360')).toBe('any')
    })
})
