/** How many tiles of `size` fit in `available` space when tiles are separated by `gap`. */
export function gridItemsThatFit(available: number, size: number, gap: number): number {
    if (!(size > 0) || !(available > 0)) {
        return 0
    }
    return Math.max(0, Math.floor((available + gap) / (size + gap)))
}

/**
 * Tile to focus after LT / RT in a continuous grid: one screen (`rows` rows of `columns`) up or down,
 * keeping the column, clamped to the first / last tile. Returns -1 for an empty grid.
 */
export function jumpIndex(index: number, total: number, columns: number, rows: number, step: -1 | 1): number {
    if (!(total > 0)) return -1
    const from = Math.min(Math.max(0, Math.floor(index) || 0), total - 1)
    const span = Math.max(1, Math.floor(columns) || 1) * Math.max(1, Math.floor(rows) || 1)
    return Math.min(Math.max(0, from + step * span), total - 1)
}

/** How many tiles a continuous grid renders: enough to reach `wanted`, grown in whole batches, never past `total`. */
export function renderCountFor(wanted: number, total: number, batch: number): number {
    const size = Math.max(1, Math.floor(batch) || 1)
    const need = Math.max(size, Math.ceil((Math.max(0, wanted) + 1) / size) * size)
    return Math.min(Math.max(0, total), need)
}
