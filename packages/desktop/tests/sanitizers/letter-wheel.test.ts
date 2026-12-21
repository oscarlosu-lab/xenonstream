import {
    angleToWheelIndex,
    buildLetterWheelItems,
    LETTER_WHEEL_HOLD_MS,
    letterWheelSlotPosition,
    readRtHold,
    RtHoldState,
    stepWheelIndex,
} from '../../shared/letterWheel'
import { LetterCount } from '../../shared/catalogFilters'

describe('Radial A-Z letter wheel helpers', () => {
    const sampleLetters: LetterCount[] = [
        { letter: '#', count: 3 },
        { letter: 'A', count: 12 },
        { letter: 'B', count: 0 },
        { letter: 'C', count: 5 },
        { letter: 'M', count: 8 },
        { letter: 'Z', count: 0 },
    ]

    test('builds 28 slots (All + # + A-Z) and disables zero-count letters when catalog has counts', () => {
        const items = buildLetterWheelItems(sampleLetters, 28, 'All')
        expect(items).toHaveLength(28)
        expect(items[0]).toEqual({ letter: '', label: 'All', count: 28, disabled: false })
        expect(items.find((i) => i.letter === 'A')?.disabled).toBe(false)
        expect(items.find((i) => i.letter === 'B')?.disabled).toBe(true)
        expect(items.find((i) => i.letter === 'C')?.count).toBe(5)
        expect(items.find((i) => i.letter === 'Z')?.disabled).toBe(true)
    })

    test('places slot 0 at 12 o clock and distributes slots clockwise', () => {
        const top = letterWheelSlotPosition(0, 28, 100)
        expect(top.x).toBeCloseTo(0, 4)
        expect(top.y).toBeCloseTo(-100, 4)
        expect(top.angleDeg).toBe(0)

        const right = letterWheelSlotPosition(7, 28, 100)
        expect(right.x).toBeCloseTo(100, 4)
        expect(right.y).toBeCloseTo(0, 4)
        expect(right.angleDeg).toBe(90)
    })

    test('maps stick direction to nearest enabled slot and respects deadzone', () => {
        const items = buildLetterWheelItems(sampleLetters, 28, 'All')
        expect(angleToWheelIndex(0.1, 0.1, items)).toBe(-1)
        // Straight up -> All (slot 0)
        expect(angleToWheelIndex(0, -1, items)).toBe(0)
        // Right/down -> nearest enabled slot (around G..M -> M is enabled while others are 0)
        const hit = angleToWheelIndex(1, 0, items)
        expect(hit).toBeGreaterThanOrEqual(0)
        expect(items[hit].disabled).toBe(false)
    })

    test('stepWheelIndex skips disabled letters and wraps cleanly', () => {
        const items = buildLetterWheelItems(sampleLetters, 28, 'All')
        // 0='All', 1='#', 2='A', 3='B'(disabled), 4='C'
        expect(stepWheelIndex(2, items, 1)).toBe(4)
        expect(stepWheelIndex(4, items, -1)).toBe(2)
        expect(stepWheelIndex(0, items, -1)).toBe(14) // wraps backward to M (last enabled)
        expect(stepWheelIndex(14, items, 1)).toBe(0) // wraps forward to All
    })

    test('readRtHold distinguishes short tap vs hold-to-open wheel vs release', () => {
        const state: RtHoldState = { openedWheel: false }
        // Short tap
        expect(readRtHold(state, true, 100, true)).toBe('holding')
        expect(readRtHold(state, true, 250, true)).toBe('holding')
        expect(readRtHold(state, false, 280, true)).toBe('tap')
        expect(readRtHold(state, false, 300, true)).toBe('idle')

        // Hold past threshold -> open wheel -> hold -> release
        expect(readRtHold(state, true, 1000, true)).toBe('holding')
        expect(readRtHold(state, true, 1000 + LETTER_WHEEL_HOLD_MS, true)).toBe('open_wheel')
        expect(readRtHold(state, true, 1500, true)).toBe('wheel_held')
        expect(readRtHold(state, false, 1600, true)).toBe('wheel_release')
        expect(readRtHold(state, false, 1650, true)).toBe('idle')
    })
})
