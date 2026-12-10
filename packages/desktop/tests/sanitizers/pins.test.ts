import { isPinned, normalizePins, PIN_LIMIT, togglePin } from '../../shared/pins'
import { readMenuTap, MENU_TAP_MAX_MS, MenuTapState } from '../../renderer/lib/use-gamepad-navigation'

describe('pins', () => {
    test('stored value is cleaned: strings only, no duplicates, capped', () => {
        expect(normalizePins(undefined)).toEqual([])
        expect(normalizePins('abc')).toEqual([])
        expect(normalizePins(['a', 2, '', 'b', 'a', null])).toEqual(['a', 'b'])
        expect(normalizePins(Array.from({ length: 40 }, (_, i) => `t${ i }`))).toHaveLength(PIN_LIMIT)
    })

    test('pinning puts the newest pin first; pinning again unpins', () => {
        const first = togglePin(['a', 'b'], 'c')
        expect(first).toEqual({ pins: ['c', 'a', 'b'], pinned: true })
        expect(isPinned(first.pins, 'c')).toBe(true)
        expect(togglePin(first.pins, 'a')).toEqual({ pins: ['c', 'b'], pinned: false })
    })

    test('a full list drops the oldest pin', () => {
        const full = Array.from({ length: PIN_LIMIT }, (_, i) => `t${ i }`)
        const next = togglePin(full, 'new').pins
        expect(next).toHaveLength(PIN_LIMIT)
        expect(next[0]).toBe('new')
        expect(next).not.toContain(`t${ PIN_LIMIT - 1 }`)
    })

    test('an empty id is never pinned', () => {
        expect(togglePin(['a'], '')).toEqual({ pins: ['a'], pinned: false })
    })
})

function pad(pressed: number[]) {
    return { buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: 0 })) } as unknown as Gamepad
}

function run(frames: [number[], number][]) {
    const state: MenuTapState = { clean: false }
    return frames.map(([buttons, time]) => readMenuTap(state, pad(buttons), time))
}

describe('☰ tap for tile options', () => {
    test('a short press on its own fires once, on release', () => {
        expect(run([[[9], 0], [[9], 100], [[], 150]])).toEqual([false, false, true])
    })

    test('a long press belongs to the held system-menu combo', () => {
        expect(run([[[9], 0], [[9], MENU_TAP_MAX_MS + 50], [[], MENU_TAP_MAX_MS + 80]])).toEqual([false, false, false])
    })

    test('☰ with LB/RB or View is a combo, never a tap', () => {
        expect(run([[[4, 5], 0], [[4, 5, 9], 30], [[], 120]])).toEqual([false, false, false])
        expect(run([[[9], 0], [[8, 9], 40], [[], 120]])).toEqual([false, false, false])
    })

    test('no pad means no tap', () => {
        const state: MenuTapState = { clean: false }
        expect(readMenuTap(state, undefined, 0)).toBe(false)
    })
})
