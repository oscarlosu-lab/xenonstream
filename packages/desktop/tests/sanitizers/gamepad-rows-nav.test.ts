import { closestInDirection, closestInRows } from '../../renderer/lib/use-gamepad-navigation'

type Box = [left: number, top: number, width: number, height: number]

function rect([left, top, width, height]: Box) {
    return { left, top, width, height, right: left + width, bottom: top + height } as DOMRect
}

function makeRow(box: Box) {
    return { getBoundingClientRect: () => rect(box) } as unknown as HTMLElement
}

function makeItem(name: string, box: Box, row: HTMLElement | null = null) {
    return {
        name,
        getBoundingClientRect: () => rect(box),
        closest: (selector: string) => (selector === '[data-gamepad-row]' ? row : null),
        contains: () => false,
    } as unknown as HTMLElement & { name: string }
}

// Home-like page: a row of tiles, a line of console buttons, then a second row scrolled sideways.
const rowA = makeRow([0, 100, 1000, 160])
const rowB = makeRow([0, 500, 1000, 160])
const a1 = makeItem('a1', [20, 110, 140, 140], rowA)
const a2 = makeItem('a2', [180, 110, 140, 140], rowA)
const a3 = makeItem('a3', [340, 110, 140, 140], rowA)
const play = makeItem('play', [270, 330, 42, 42])
const power = makeItem('power', [330, 330, 42, 42])
const b1 = makeItem('b1', [-150, 510, 140, 140], rowB)
const b2 = makeItem('b2', [10, 510, 140, 140], rowB)
const b3 = makeItem('b3', [170, 510, 140, 140], rowB)
const all = [a1, a2, a3, play, power, b1, b2, b3]

describe('row-aware vertical navigation', () => {
    test('down from a tile lands on the next line of controls, nearest horizontally', () => {
        expect(closestInRows(a2, all, 'down')).toBe(play)
    })

    test('down from loose controls enters the next row at the nearest tile', () => {
        expect(closestInRows(power, all, 'down')).toBe(b3)
    })

    test('up from a row skips its own tiles and reaches the previous band', () => {
        expect(closestInRows(b1, all, 'up')).toBe(play)
        expect(closestInRows(play, all, 'up')).toBe(a2)
    })

    test('no candidates in that direction gives undefined', () => {
        expect(closestInRows(a1, all, 'up')).toBeUndefined()
    })

    test('pages without rows fall back to the generic spatial search', () => {
        const x = makeItem('x', [0, 0, 100, 40])
        const y = makeItem('y', [0, 100, 100, 40])
        expect(closestInRows(x, [x, y], 'down')).toBeUndefined()
        expect(closestInDirection(x, [x, y], 'down')).toBe(y)
    })

    test('horizontal moves keep the generic search inside a row', () => {
        expect(closestInDirection(a1, all, 'right')).toBe(a2)
    })
})
