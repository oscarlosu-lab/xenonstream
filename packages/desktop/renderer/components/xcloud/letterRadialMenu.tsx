import React from 'react'
import { useTranslation } from 'react-i18next'
import { CatalogLetter, LetterCount } from '../../../shared/catalogFilters'
import {
    angleToWheelIndex,
    buildLetterWheelItems,
    letterWheelSlotPosition,
    stepWheelIndex,
} from '../../../shared/letterWheel'
import {
    GAMEPAD_LETTER_WHEEL_MODAL_ATTR,
    GAMEPAD_LETTER_WHEEL_RELEASE_EVENT,
} from '../../lib/use-gamepad-navigation'
import { Glyph } from '../ui/buttonhints'

interface LetterRadialMenuProps {
    open: boolean
    activeLetter: CatalogLetter
    letters: LetterCount[]
    totalCount: number
    openedByHold: boolean
    onSelect: (letter: CatalogLetter) => void
    onClose: () => void
}

const WHEEL_RADIUS_PX = 166
const WHEEL_SIZE_PX = 396

function LetterRadialMenu({
    open,
    activeLetter,
    letters,
    totalCount,
    openedByHold,
    onSelect,
    onClose,
}: LetterRadialMenuProps) {
    const { t } = useTranslation()
    const allLabel = t('catalog.letters.all')

    const items = React.useMemo(
        () => buildLetterWheelItems(letters, totalCount, allLabel),
        [letters, totalCount, allLabel],
    )

    const initialIndex = React.useMemo(() => {
        const idx = items.findIndex((item) => item.letter === activeLetter && !item.disabled)
        return idx >= 0 ? idx : 0
    }, [items, activeLetter])

    const [selectedIndex, setSelectedIndex] = React.useState(initialIndex)
    const selectedIndexRef = React.useRef(selectedIndex)
    selectedIndexRef.current = selectedIndex

    const itemsRef = React.useRef(items)
    itemsRef.current = items

    const onSelectRef = React.useRef(onSelect)
    onSelectRef.current = onSelect

    const onCloseRef = React.useRef(onClose)
    onCloseRef.current = onClose

    const openedByHoldRef = React.useRef(openedByHold)
    openedByHoldRef.current = openedByHold

    const aimedWithStickRef = React.useRef(false)
    const aWasDownOnOpenRef = React.useRef(false)
    const bWasDownOnOpenRef = React.useRef(false)
    const prevDirRef = React.useRef<-1 | 0 | 1>(0)
    const nextRepeatRef = React.useRef(0)

    React.useEffect(() => {
        if (!open) {
            return
        }
        setSelectedIndex(initialIndex)
        selectedIndexRef.current = initialIndex
        aimedWithStickRef.current = false
        prevDirRef.current = 0
        nextRepeatRef.current = 0

        if (typeof navigator !== 'undefined' && navigator.getGamepads) {
            const pads = navigator.getGamepads()
            aWasDownOnOpenRef.current = pads.some((p) => Boolean(p?.connected && p.buttons[0]?.pressed))
            bWasDownOnOpenRef.current = pads.some((p) => Boolean(p?.connected && p.buttons[1]?.pressed))
        } else {
            aWasDownOnOpenRef.current = false
            bWasDownOnOpenRef.current = false
        }
    }, [open, initialIndex])

    React.useEffect(() => {
        if (!open) {
            return undefined
        }

        const commitIndex = (idx: number) => {
            const list = itemsRef.current
            const item = list[idx]
            if (!item || item.disabled) {
                return
            }
            onSelectRef.current(item.letter)
        }

        const onRtRelease = () => {
            if (openedByHoldRef.current && aimedWithStickRef.current) {
                commitIndex(selectedIndexRef.current)
            }
        }

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                onCloseRef.current()
            } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                event.preventDefault()
                event.stopPropagation()
                const next = stepWheelIndex(selectedIndexRef.current, itemsRef.current, 1)
                setSelectedIndex(next)
            } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                event.preventDefault()
                event.stopPropagation()
                const next = stepWheelIndex(selectedIndexRef.current, itemsRef.current, -1)
                setSelectedIndex(next)
            } else if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                event.stopPropagation()
                commitIndex(selectedIndexRef.current)
            }
        }

        const poll = () => {
            if (typeof document === 'undefined' || document.hidden || !document.hasFocus()) {
                return
            }
            if (typeof navigator === 'undefined' || !navigator.getGamepads) {
                return
            }
            const pads = navigator.getGamepads()
            let anyA = false
            let anyB = false
            let dir: -1 | 0 | 1 = 0
            let stickIdx = -1

            for (let i = 0; i < pads.length; i++) {
                const pad = pads[i]
                if (!pad?.connected || (pad.mapping !== 'standard' && pad.buttons.length < 16)) {
                    continue
                }
                if (pad.buttons[0]?.pressed) anyA = true
                if (pad.buttons[1]?.pressed) anyB = true

                if (pad.buttons[14]?.pressed || pad.buttons[12]?.pressed) dir = -1
                else if (pad.buttons[15]?.pressed || pad.buttons[13]?.pressed) dir = 1

                const lx = pad.axes[0] ?? 0
                const ly = pad.axes[1] ?? 0
                const rx = pad.axes[2] ?? 0
                const ry = pad.axes[3] ?? 0
                const leftHit = angleToWheelIndex(lx, ly, itemsRef.current)
                const rightHit = leftHit >= 0 ? -1 : angleToWheelIndex(rx, ry, itemsRef.current)
                if (stickIdx < 0) {
                    stickIdx = leftHit >= 0 ? leftHit : rightHit
                }
            }

            if (!anyA) aWasDownOnOpenRef.current = false
            if (!anyB) bWasDownOnOpenRef.current = false

            if (anyB && !bWasDownOnOpenRef.current) {
                bWasDownOnOpenRef.current = true
                onCloseRef.current()
                return
            }
            if (anyA && !aWasDownOnOpenRef.current) {
                aWasDownOnOpenRef.current = true
                commitIndex(selectedIndexRef.current)
                return
            }

            if (stickIdx >= 0) {
                aimedWithStickRef.current = true
                if (stickIdx !== selectedIndexRef.current) {
                    selectedIndexRef.current = stickIdx
                    setSelectedIndex(stickIdx)
                }
            }

            const now = performance.now()
            if (dir !== 0) {
                const firstPress = dir !== prevDirRef.current
                if (firstPress || now >= nextRepeatRef.current) {
                    nextRepeatRef.current = now + (firstPress ? 280 : 95)
                    const next = stepWheelIndex(selectedIndexRef.current, itemsRef.current, dir)
                    selectedIndexRef.current = next
                    setSelectedIndex(next)
                }
            }
            prevDirRef.current = dir
        }

        window.addEventListener(GAMEPAD_LETTER_WHEEL_RELEASE_EVENT, onRtRelease)
        window.addEventListener('keydown', onKeyDown, true)
        const timer = window.setInterval(poll, 32)
        return () => {
            window.removeEventListener(GAMEPAD_LETTER_WHEEL_RELEASE_EVENT, onRtRelease)
            window.removeEventListener('keydown', onKeyDown, true)
            window.clearInterval(timer)
        }
    }, [open])

    if (!open) {
        return null
    }

    const safeIndex = selectedIndex >= 0 && selectedIndex < items.length ? selectedIndex : 0
    const activeItem = items[safeIndex]
    const pointerPos = letterWheelSlotPosition(safeIndex, items.length, 108)
    const countLabel = activeItem.count === 1
        ? t('catalog.gameCountOne')
        : t('catalog.gameCount', { count: activeItem.count })

    const dialogProps: Record<string, string> = {
        [GAMEPAD_LETTER_WHEEL_MODAL_ATTR]: '',
    }

    return (
        <div
            className="xs-letterwheel-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={ t('catalog.letterWheel.title') }
            { ...dialogProps }
            onClick={ (event) => {
                if (event.target === event.currentTarget) {
                    onClose()
                }
            } }
        >
            <div
                className="xs-letterwheel-ring"
                style={{ width: WHEEL_SIZE_PX, height: WHEEL_SIZE_PX }}
            >
                <div
                    className="xs-letterwheel-pointer"
                    style={{
                        transform: `translate(-50%, -100%) rotate(${pointerPos.angleDeg}deg)`,
                    }}
                    aria-hidden="true"
                />
                { items.map((item, index) => {
                    const pos = letterWheelSlotPosition(index, items.length, WHEEL_RADIUS_PX)
                    const selected = index === safeIndex
                    const current = item.letter === activeLetter
                    return (
                        <button
                            key={ item.letter || 'all' }
                            type="button"
                            disabled={ item.disabled }
                            data-letter-wheel-slot={ item.letter || 'all' }
                            className={[
                                'xs-letterwheel-slot',
                                item.letter === '' ? 'xs-letterwheel-slot-all' : '',
                                selected ? 'xs-letterwheel-slot-selected' : '',
                                current ? 'xs-letterwheel-slot-current' : '',
                            ].filter(Boolean).join(' ')}
                            style={{
                                left: `calc(50% + ${pos.x.toFixed(2)}px)`,
                                top: `calc(50% + ${pos.y.toFixed(2)}px)`,
                            }}
                            title={ `${item.label} (${item.count})` }
                            onMouseEnter={ () => {
                                if (!item.disabled) {
                                    setSelectedIndex(index)
                                }
                            } }
                            onClick={ () => {
                                if (!item.disabled) {
                                    onSelect(item.letter)
                                }
                            } }
                        >
                            { item.label }
                        </button>
                    )
                }) }
                <div className="xs-letterwheel-hub">
                    <div className="xs-letterwheel-hub-title">{ t('catalog.letterWheel.title') }</div>
                    <div className="xs-letterwheel-hub-letter" data-letter-wheel-current="">
                        { activeItem.label }
                    </div>
                    <div className="xs-letterwheel-hub-count">{ countLabel }</div>
                    <div className="xs-letterwheel-hub-hints">
                        <span><Glyph button="ls" /> { t('catalog.letterWheel.aimHint') }</span>
                        <span><Glyph button="a" /> { t('catalog.letterWheel.confirmHint') }</span>
                        <span><Glyph button="b" /> { t('hints.back') }</span>
                    </div>
                </div>
            </div>
        </div>
    )
}

export default LetterRadialMenu
