import {
    INITIAL_FOCUS_RETRY_WINDOW_MS,
    ignoresCarriedInput,
    isTextEntryElement,
    readScrollStick,
    shouldRetryInitialFocus,
} from '../../renderer/lib/use-gamepad-navigation'

function makePad(axes: number[]) {
    return {
        connected: true,
        mapping: 'standard',
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
        axes,
    } as unknown as Gamepad
}

function makeInput(tagName: string, type?: string) {
    return {
        tagName,
        getAttribute: (name: string) => (name === 'type' ? type ?? null : null),
    } as unknown as Element
}

describe('Gamepad navigation reliability helpers', () => {
    test('treats every text-like field as text entry so B leaves it instead of going back', () => {
        for (const type of ['text', 'search', 'password', 'number', 'email', 'url', 'tel', undefined]) {
            expect(isTextEntryElement(makeInput('INPUT', type))).toBe(true)
        }
        expect(isTextEntryElement(makeInput('TEXTAREA'))).toBe(true)
        expect(isTextEntryElement(makeInput('INPUT', 'SEARCH'))).toBe(true)
    })

    test('does not treat toggles, sliders or buttons as text entry', () => {
        for (const type of ['checkbox', 'radio', 'range', 'button', 'submit']) {
            expect(isTextEntryElement(makeInput('INPUT', type))).toBe(false)
        }
        expect(isTextEntryElement(makeInput('BUTTON'))).toBe(false)
        expect(isTextEntryElement(null)).toBe(false)
        expect(isTextEntryElement(undefined)).toBe(false)
    })

    test('right stick scrolls only outside the dead zone, faster at full deflection', () => {
        expect(readScrollStick(makePad([0, 0, 0.1, -0.2]))).toBeUndefined()
        const half = readScrollStick(makePad([0, 0, 0, 0.6]))
        const full = readScrollStick(makePad([0, 0, 0, 1]))
        expect(half?.dy).toBeGreaterThan(0)
        expect(full?.dy).toBeGreaterThan(half?.dy ?? 0)
        expect(readScrollStick(makePad([0, 0, 0, -1]))?.dy).toBeLessThan(0)
        expect(readScrollStick(makePad([0, 0]))).toBeUndefined()
    })

    test('left stick never scrolls (it moves focus)', () => {
        expect(readScrollStick(makePad([1, 1, 0, 0]))).toBeUndefined()
    })

    test('initial focus retries only on an empty page, only for a short window, and never after input', () => {
        expect(shouldRetryInitialFocus(0, 0, false, false)).toBe(true)
        expect(shouldRetryInitialFocus(INITIAL_FOCUS_RETRY_WINDOW_MS - 1, 0, false, false)).toBe(true)
        expect(shouldRetryInitialFocus(INITIAL_FOCUS_RETRY_WINDOW_MS, 0, false, false)).toBe(false)
        expect(shouldRetryInitialFocus(100, 5, false, false)).toBe(false)
        expect(shouldRetryInitialFocus(100, 0, true, false)).toBe(false)
        expect(shouldRetryInitialFocus(100, 0, false, true)).toBe(false)
    })
})

describe('input still held from the previous screen', () => {
    it('never lets a held button act on the new screen', () => {
        expect(ignoresCarriedInput('activate', false)).toBe(true)
        expect(ignoresCarriedInput('back', false)).toBe(true)
        expect(ignoresCarriedInput('page_next', true)).toBe(true)
    })

    it('keeps a held direction moving, except over a game', () => {
        expect(ignoresCarriedInput('down', false)).toBe(false)
        expect(ignoresCarriedInput('down', true)).toBe(true)
        expect(ignoresCarriedInput(undefined, true)).toBe(false)
    })
})
