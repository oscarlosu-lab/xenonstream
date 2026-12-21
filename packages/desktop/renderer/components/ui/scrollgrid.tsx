import React from 'react'
import { jumpIndex, renderCountFor } from '../../../shared/gridLayout'
import { GAMEPAD_FILTER_EVENT, GAMEPAD_FOCUS_REQUEST_EVENT } from '../../lib/use-gamepad-navigation'

const TILE_WIDTH = 145
const TILE_HEIGHT = 155
const COLUMN_GAP = 16
const ROW_GAP = 8
// Same inset as h2.title and the catalog filter row.
const INLINE_INSET = 20
// Tiles added each time the end of the grid comes near (about 6 rows on a 1280 px wide window).
const BATCH = 60
// Header (70 px) + sticky context & category bar (~76 px) + button hints bar: what is left is one "screen" of rows for LT / RT.
const CHROME_HEIGHT = 212

export interface ScrollGridGroupHeader {
    letter: string;
    count: number;
}

interface ScrollGridProps {
    /** LT / RT jump one screen of rows (library). */
    gamepadJump?: boolean;
    /** Optional Xbox Series letter section headers keyed by first tile index in the group. */
    groupHeaders?: ReadonlyMap<number, ScrollGridGroupHeader>;
    onGroupSelect?: (letter: string) => void;
    children: React.ReactNode;
}

/**
 * Console-style continuous grid: no pages, tiles are added as the end comes into view,
 * and LT / RT jump a screen at a time keeping the column.
 */
function ScrollGrid({ gamepadJump = false, groupHeaders, onGroupSelect, children }: ScrollGridProps) {
    const items = React.Children.toArray(children)
    const total = items.length
    const [rendered, setRendered] = React.useState(() => renderCountFor(0, total, BATCH))
    const gridRef = React.useRef<HTMLDivElement>(null)
    const sentinelRef = React.useRef<HTMLDivElement>(null)
    const pendingFocus = React.useRef(-1)

    const shown = Math.min(rendered, total)

    // Grow when the end of the grid gets within a screen of the viewport.
    React.useEffect(() => {
        const sentinel = sentinelRef.current
        if (!sentinel || shown >= total || typeof IntersectionObserver === 'undefined') return undefined
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                setRendered((count) => renderCountFor(count, total, BATCH))
            }
        }, { rootMargin: '800px 0px' })
        observer.observe(sentinel)
        return () => observer.disconnect()
    }, [shown, total])

    const focusTile = React.useCallback((index: number) => {
        const tiles = gridRef.current?.querySelectorAll<HTMLElement>('[data-gamepad-tile]')
        const tile = tiles?.[index]
        if (!tile) return false
        window.dispatchEvent(new CustomEvent(GAMEPAD_FOCUS_REQUEST_EVENT, { detail: { element: tile } }))
        tile.scrollIntoView?.({ block: 'center', inline: 'nearest' })
        return true
    }, [])

    // A jump past the rendered tiles waits for them to mount.
    React.useEffect(() => {
        if (pendingFocus.current < 0) return
        let frames = 0
        let raf = 0
        const attempt = () => {
            if (focusTile(pendingFocus.current) || ++frames > 60) {
                pendingFocus.current = -1
                return
            }
            raf = window.requestAnimationFrame(attempt)
        }
        raf = window.requestAnimationFrame(attempt)
        return () => window.cancelAnimationFrame(raf)
    }, [shown, focusTile])

    React.useEffect(() => {
        if (!gamepadJump) return undefined
        const onJump = (event: Event) => {
            const grid = gridRef.current
            if (!grid || total === 0) return
            const step = (event as CustomEvent<{ step?: number }>).detail?.step === -1 ? -1 : 1
            const cells = Array.from(grid.querySelectorAll<HTMLElement>('.component_scrollgrid_cell'))
            const tiles = Array.from(grid.querySelectorAll<HTMLElement>('[data-gamepad-tile]'))
            const active = document.activeElement
            const index = Math.max(0, tiles.findIndex((tile) => tile === active || tile.contains(active)))
            const firstTop = cells[0]?.offsetTop ?? 0
            const columns = Math.max(1, cells.filter((cell) => cell.offsetTop === firstTop).length)
            const rows = Math.max(1, Math.floor((window.innerHeight - CHROME_HEIGHT) / (TILE_HEIGHT + ROW_GAP)))
            const target = jumpIndex(index, total, columns, rows, step)
            if (target < 0) return
            if (target >= shown) {
                pendingFocus.current = target
                setRendered(renderCountFor(target, total, BATCH))
                return
            }
            focusTile(target)
        }
        window.addEventListener(GAMEPAD_FILTER_EVENT, onJump)
        return () => window.removeEventListener(GAMEPAD_FILTER_EVENT, onJump)
    }, [gamepadJump, total, shown, focusTile])

    const hasGroups = Boolean(groupHeaders && groupHeaders.size > 0)

    return (
        <React.Fragment>
            <div ref={ gridRef } className="component_scrollgrid" style={{
                display: 'grid',
                gridTemplateColumns: `repeat(auto-fill, ${TILE_WIDTH}px)`,
                gridAutoRows: hasGroups ? 'auto' : `${TILE_HEIGHT}px`,
                columnGap: COLUMN_GAP,
                rowGap: ROW_GAP,
                justifyContent: 'start',
                alignContent: 'start',
                paddingInline: INLINE_INSET,
                marginTop: 18,
                paddingBottom: 24,
            }}>
                { items.slice(0, shown).map((child, index) => {
                    const group = groupHeaders?.get(index)
                    return (
                        <React.Fragment key={ React.isValidElement(child) && child.key !== null ? child.key : index }>
                            { group ? (
                                <div className="component_scrollgrid_group" role="heading" aria-level={ 3 }>
                                    <button
                                        type="button"
                                        className="component_scrollgrid_groupbtn"
                                        data-gamepad-skip=""
                                        tabIndex={ -1 }
                                        onClick={ () => onGroupSelect?.(group.letter) }
                                    >
                                        <span className="component_scrollgrid_groupletter">{ group.letter }</span>
                                        <span className="component_scrollgrid_groupcount">{ group.count }</span>
                                    </button>
                                    <span className="component_scrollgrid_groupline" aria-hidden="true" />
                                </div>
                            ) : null }
                            <div className="component_scrollgrid_cell">
                                { child }
                            </div>
                        </React.Fragment>
                    )
                }) }
            </div>
            { shown < total ? <div ref={ sentinelRef } className="component_scrollgrid_sentinel" aria-hidden="true" /> : null }
        </React.Fragment>
    )
}

export default ScrollGrid
