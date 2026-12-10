import { computeTitleBadges, isInGamePass, isOwnedApprox } from '../../shared/titleBadges'

const seriesAndOne = {
    Attributes: [{ Name: 'ConsoleGen9Optimized' }, { Name: 'XblAchievements' }],
    AvailablePlatforms: ['XboxOne', 'XboxSeriesX', 'XCloud'],
}

describe('Title badges', () => {
    test('Game Pass title: Game Pass + Series + One, not owned', () => {
        const badges = computeTitleBadges({
            hasEntitlement: true,
            catalogDetails: { ...seriesAndOne, PassMetadataByPassProductId: { CFQ7TTC0K6L8: { EntryDateUTC: '2025-03-18T16:00:00Z' } } },
        })
        expect(badges).toEqual(['gamepass', 'series', 'one'])
    })

    test('purchased title outside Game Pass shows as owned', () => {
        const source = { hasEntitlement: true, isFreeInStore: false, catalogDetails: { AvailablePlatforms: ['XboxSeriesX'] } }
        expect(isOwnedApprox(source)).toBe(true)
        expect(computeTitleBadges(source)).toEqual(['owned'])
    })

    test('free-to-play title is free, never owned', () => {
        const source = { hasEntitlement: true, isFreeInStore: true, catalogDetails: { Attributes: [{ Name: 'ConsoleKeyboardMouse' }] } }
        expect(isOwnedApprox(source)).toBe(false)
        expect(computeTitleBadges(source)).toEqual(['free', 'kbm'])
    })

    test('title the user cannot play is not owned', () => {
        expect(computeTitleBadges({ hasEntitlement: false, catalogDetails: seriesAndOne })).toEqual(['series', 'one'])
    })

    test('empty pass metadata is not Game Pass', () => {
        expect(isInGamePass({ catalogDetails: { PassMetadataByPassProductId: {} } })).toBe(false)
        expect(isInGamePass({ catalogDetails: null })).toBe(false)
    })

    test('tolerates missing or malformed catalog data', () => {
        expect(computeTitleBadges(undefined)).toEqual([])
        expect(computeTitleBadges({ catalogDetails: { Attributes: 'x', AvailablePlatforms: [1, null] } })).toEqual([])
        expect(computeTitleBadges({ catalogDetails: { Attributes: [null, { Name: 3 }] } })).toEqual([])
    })
})
