import { storeSlug, storeUrl } from '../../shared/storeLink'

describe('store link', () => {
    test('builds the Xbox Store page from the store id', () => {
        expect(storeUrl('BT5P2X999VH2', 'Fortnite', 'es-ES')).toBe('https://www.xbox.com/es-ES/games/store/fortnite/BT5P2X999VH2')
        expect(storeUrl(' bt5p2x999vh2 ', 'Fortnite')).toBe('https://www.xbox.com/games/store/fortnite/BT5P2X999VH2')
    })

    test('no link without a valid store id', () => {
        expect(storeUrl(undefined, 'Fortnite')).toBe('')
        expect(storeUrl('', 'Fortnite')).toBe('')
        expect(storeUrl('BT5P2X999VH2/../x', 'Fortnite')).toBe('')
        expect(storeUrl(12345, 'Fortnite')).toBe('')
    })

    test('unexpected language values are left out of the URL', () => {
        expect(storeUrl('BT5P2X999VH2', 'Fortnite', '../evil')).toBe('https://www.xbox.com/games/store/fortnite/BT5P2X999VH2')
    })

    test('slug: accents dropped, symbols collapsed, never empty', () => {
        expect(storeSlug('Pokémon: Edición Especial™')).toBe('pokemon-edicion-especial')
        expect(storeSlug('ドラゴン')).toBe('game')
        expect(storeSlug(undefined)).toBe('game')
    })
})
