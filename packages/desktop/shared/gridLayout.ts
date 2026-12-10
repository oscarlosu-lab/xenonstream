/** How many tiles of `size` fit in `available` space when tiles are separated by `gap`. */
export function gridItemsThatFit(available: number, size: number, gap: number): number {
    if (!(size > 0) || !(available > 0)) {
        return 0
    }
    return Math.max(0, Math.floor((available + gap) / (size + gap)))
}
