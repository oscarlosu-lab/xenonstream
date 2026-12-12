import { homeSections, initialFocusSection, selectOptimizedTitles, takeUnseen } from '../../shared/homeRows'

const optimized = { Attributes: [{ Name: 'ConsoleGen9Optimized' }] }

describe('Console-style Home rows', () => {
    test('cloud accounts get rows around their consoles', () => {
        expect(homeSections({ xCloudAvailable: true, classicLayout: false, hasPins: false }))
            .toEqual(['jumpBackIn', 'consoles', 'recentlyAdded', 'optimized', 'library'])
        expect(homeSections({ xCloudAvailable: true, classicLayout: false, hasPins: true })[1]).toBe('pinned')
    })

    test('classic layout and console-only accounts keep the consoles-only Home', () => {
        expect(homeSections({ xCloudAvailable: true, classicLayout: true, hasPins: true })).toEqual(['consoles'])
        expect(homeSections({ xCloudAvailable: false, classicLayout: false, hasPins: true })).toEqual(['consoles'])
    })

    test('initial focus goes to the first row with content', () => {
        const sections = homeSections({ xCloudAvailable: true, classicLayout: false, hasPins: false })
        expect(initialFocusSection(sections, { jumpBackIn: 3, consoles: 1 })).toBe('jumpBackIn')
        expect(initialFocusSection(sections, { jumpBackIn: 0, consoles: 1 })).toBe('consoles')
        expect(initialFocusSection(sections, {})).toBeUndefined()
    })

    test('rows skip titles already shown above and respect the limit', () => {
        const seen = new Set<string>()
        expect(takeUnseen(['a', 'b', 'a', '', 7], seen)).toEqual(['a', 'b'])
        expect(takeUnseen(['b', 'c', 'd', 'e'], seen, 2)).toEqual(['c', 'd'])
    })

    test('optimized row lists playable Series X|S titles, newest first', () => {
        expect(selectOptimizedTitles([
            { titleId: 'old', hasEntitlement: true, catalogDetails: optimized, releaseDate: '2020-11-10T00:00:00Z' },
            { titleId: 'locked', hasEntitlement: false, catalogDetails: optimized, releaseDate: '2024-01-01T00:00:00Z' },
            { titleId: 'plain', hasEntitlement: true, catalogDetails: { Attributes: [] } },
            { titleId: 'new', hasEntitlement: true, catalogDetails: optimized, releaseDate: '2025-03-01T00:00:00Z' },
            { titleId: 'undated', hasEntitlement: true, catalogDetails: optimized, releaseDate: 'soon' },
            { titleId: 'placeholder', hasEntitlement: true, catalogDetails: optimized, releaseDate: '9998-12-30T00:00:00Z' },
        ])).toEqual(['new', 'old', 'undated', 'placeholder'])
    })
})
