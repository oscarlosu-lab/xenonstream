import { gridItemsThatFit, jumpIndex, renderCountFor } from '../../shared/gridLayout'
import { closestInDirection } from '../../renderer/lib/use-gamepad-navigation'

const TILE_WIDTH = 145
const TILE_HEIGHT = 155

function makeTile(id: string, left: number, top: number): any {
    return {
        id,
        getBoundingClientRect: () => ({
            left,
            top,
            width: TILE_WIDTH,
            height: TILE_HEIGHT,
            right: left + TILE_WIDTH,
            bottom: top + TILE_HEIGHT,
        }),
    }
}

function makeRow(prefix: string, count: number, top: number): any[] {
    const row: any[] = []
    for (let i = 0; i < count; i++) {
        // Same column tracks on every row: 20px inset, 145px tiles, 16px gap.
        row.push(makeTile(prefix + i, 20 + i * (TILE_WIDTH + 16), top))
    }
    return row
}

describe('Library grid layout', () => {
    test('gridItemsThatFit counts tiles including the gaps between them', () => {
        expect(gridItemsThatFit(145, 145, 16)).toBe(1)
        expect(gridItemsThatFit(305, 145, 16)).toBe(1)
        expect(gridItemsThatFit(306, 145, 16)).toBe(2)
        expect(gridItemsThatFit(1120, 145, 16)).toBe(7)
        expect(gridItemsThatFit(0, 145, 16)).toBe(0)
        expect(gridItemsThatFit(500, 0, 16)).toBe(0)
    })

    test('D-pad moves between a full row and a shorter last row', () => {
        const row1 = makeRow('r1c', 7, 200)
        const row2 = makeRow('r2c', 6, 363)
        const all = row1.concat(row2)

        for (let i = 0; i < 6; i++) {
            expect(closestInDirection(row1[i], all, 'down')).toBe(row2[i])
            expect(closestInDirection(row2[i], all, 'up')).toBe(row1[i])
        }
        // The last column has nothing directly below: go to the nearest tile of the short row.
        expect(closestInDirection(row1[6], all, 'down')).toBe(row2[5])
        // Right from the end of the short row is not a dead end: it reaches the tile above-right.
        expect(closestInDirection(row2[5], all, 'right')).toBe(row1[6])
    })
})

describe('Continuous library grid', () => {
    test('LT / RT jump one screen keeping the column, clamped at both ends', () => {
        // 7 columns, 3 rows per screen: 21 tiles per jump.
        expect(jumpIndex(2, 100, 7, 3, 1)).toBe(23)
        expect(jumpIndex(23, 100, 7, 3, -1)).toBe(2)
        expect(jumpIndex(90, 100, 7, 3, 1)).toBe(99)
        expect(jumpIndex(5, 100, 7, 3, -1)).toBe(0)
        expect(jumpIndex(0, 0, 7, 3, 1)).toBe(-1)
        expect(jumpIndex(3, 10, 0, 0, 1)).toBe(4)
    })

    test('renders whole batches, enough to reach a jump target', () => {
        expect(renderCountFor(0, 2892, 60)).toBe(60)
        expect(renderCountFor(60, 2892, 60)).toBe(120)
        expect(renderCountFor(130, 2892, 60)).toBe(180)
        expect(renderCountFor(0, 12, 60)).toBe(12)
        expect(renderCountFor(5000, 2892, 60)).toBe(2892)
    })
})
