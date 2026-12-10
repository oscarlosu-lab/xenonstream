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

    test('library lists search, categories and pages', () => {
        const labels = hintsForRoute('/xcloud/library', 'view_menu').map((h) => h.label)
        expect(labels).toEqual(['select', 'back', 'search', 'category', 'page', 'options', 'menu'])
    })

    test('combo follows the chosen preset and disappears when disabled', () => {
        expect(menuComboHint('ls_rs')?.buttons).toEqual(['ls', 'rs'])
        expect(menuComboHint('view_menu')?.buttons).toEqual(['view', 'menu'])
        expect(menuComboHint('disabled')).toBeUndefined()
        expect(hintsForRoute('/settings/home', 'disabled').map((h) => h.label)).toEqual(['select', 'back'])
    })

    test('labels are unique per screen (used as React keys)', () => {
        for (const route of ['/home', '/xcloud/home', '/xcloud/library', '/xcloud/info/[titleid]', '/settings/input']) {
            const labels = hintsForRoute(route, 'lb_rb_menu').map((h) => h.label)
            expect(new Set(labels).size).toBe(labels.length)
        }
    })
})
