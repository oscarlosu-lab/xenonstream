import { hintsForRoute, menuComboHint } from '../../shared/buttonHints'

describe('Console-style button hints', () => {
    test('home shows Select, tile options and the system-menu combo, but no Back', () => {
        const hints = hintsForRoute('/home', 'lb_rb_menu')
        expect(hints.map((h) => h.label)).toEqual(['select', 'options', 'menu'])
        expect(hints[1].buttons).toEqual(['menu'])
        expect(hints[1].hold).toBeUndefined()
        expect(hints[2].buttons).toEqual(['lb', 'rb', 'menu'])
        expect(hints[2].hold).toBe(true)
    })

    test('library lists search, LB/RB category tabs and LT/RT jumps', () => {
        const labels = hintsForRoute('/xcloud/library', 'view_menu').map((h) => h.label)
        expect(labels).toEqual(['select', 'back', 'search', 'category', 'jump', 'options', 'menu'])
        expect(hintsForRoute('/xcloud/library', 'view_menu').find((h) => h.label === 'category')?.buttons).toEqual(['lb', 'rb'])
        expect(hintsForRoute('/xcloud/library', 'view_menu').find((h) => h.label === 'jump')?.buttons).toEqual(['lt', 'rt'])
    })

    test('holding Y to clear is only offered while there is a search', () => {
        const hints = hintsForRoute('/xcloud/library', 'view_menu', true)
        expect(hints.map((h) => h.label)).toEqual(['select', 'back', 'search', 'clearSearch', 'options', 'menu'])
        const hint = hints.find((h) => h.label === 'clearSearch')
        expect(hint).toEqual({ buttons: ['y'], label: 'clearSearch', hold: true })
        expect(hintsForRoute('/home', 'view_menu', true).some((h) => h.label === 'clearSearch')).toBe(false)
    })

    test('combo follows the chosen preset and disappears when disabled', () => {
        expect(menuComboHint('ls_rs')?.buttons).toEqual(['ls', 'rs'])
        expect(menuComboHint('view_menu')?.buttons).toEqual(['view', 'menu'])
        expect(menuComboHint('disabled')).toBeUndefined()
        expect(hintsForRoute('/settings/home', 'disabled').map((h) => h.label)).toEqual(['select', 'back', 'page'])
        expect(hintsForRoute('/profile', 'disabled').map((h) => h.label)).toEqual(['select', 'back'])
    })

    test('labels are unique per screen (used as React keys)', () => {
        for (const route of ['/home', '/xcloud/home', '/xcloud/library', '/xcloud/info/[titleid]', '/settings/input']) {
            const labels = hintsForRoute(route, 'lb_rb_menu').map((h) => h.label)
            expect(new Set(labels).size).toBe(labels.length)
        }
    })
})
