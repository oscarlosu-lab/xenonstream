import { computeTitleBadges, isFreeToPlay, isInGamePass, isOwnedApprox } from '../../shared/titleBadges'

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

describe('Free-to-play signal', () => {
    const price = (value: unknown) => ({ catalogDetails: { AnonymousPrice: { MSRP: { value } } } })

    test('a store price of exactly 0 counts as free even when xCloud says false', () => {
        expect(isFreeToPlay({ isFreeInStore: false, ...price(0) })).toBe(true)
        expect(computeTitleBadges({ hasEntitlement: true, ...price(0) })).toEqual(['free'])
        expect(isOwnedApprox({ hasEntitlement: true, ...price(0) })).toBe(false)
    })

    test('paid, missing or malformed prices are not free', () => {
        expect(isFreeToPlay(price(59.99))).toBe(false)
        expect(isFreeToPlay(price('0'))).toBe(false)
        expect(isFreeToPlay({ catalogDetails: { AnonymousPrice: null } })).toBe(false)
        expect(isFreeToPlay({})).toBe(false)
        expect(isFreeToPlay({ isFreeInStore: true })).toBe(true)
    })
})

describe('Game Pass dates', () => {
    const now = Date.parse('2026-12-11T00:00:00Z')
    const pass = (meta: Record<string, unknown>) => ({ catalogDetails: { PassMetadataByPassProductId: meta } })

    test('a title that already left Game Pass is not Game Pass any more', () => {
        const left = pass({ A: { EntryDateUTC: '2025-11-04T16:00:00Z', ExitDateUTC: '2026-11-16T10:00:00Z' } })
        expect(isInGamePass(left, now)).toBe(false)
        expect(isOwnedApprox({ hasEntitlement: true, ...left })).toBe(true)
    })

    test('announced titles count only from their entry date', () => {
        const soon = pass({ A: { EntryDateUTC: '2026-12-20T00:00:00Z', ExitDateUTC: '9998-12-30T00:00:00Z' } })
        expect(isInGamePass(soon, now)).toBe(false)
        expect(isInGamePass(soon, Date.parse('2026-12-21T00:00:00Z'))).toBe(true)
    })

    test('any active pass is enough; missing or broken dates mean open-ended', () => {
        expect(isInGamePass(pass({
            A: { EntryDateUTC: '2024-01-01T00:00:00Z', ExitDateUTC: '2025-01-01T00:00:00Z' },
            B: { EntryDateUTC: '2024-01-01T00:00:00Z' },
        }), now)).toBe(true)
        expect(isInGamePass(pass({ A: {} }), now)).toBe(true)
        expect(isInGamePass(pass({ A: { ExitDateUTC: 'not a date' } }), now)).toBe(true)
        expect(isInGamePass(pass({}), now)).toBe(false)
        expect(isInGamePass({}, now)).toBe(false)
    })
})
