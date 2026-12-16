import {
    armGamepadNavInputGuard,
    closestInDirection,
    closestInVerticalBand,
    INITIAL_FOCUS_RETRY_WINDOW_MS,
    ignoresCarriedInput,
    isTextEntryElement,
    readScrollStick,
    releaseGamepadNavInputGuard,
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

function boxRect(left: number, top: number, width: number, height: number): DOMRect {
    return {
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
    } as DOMRect
}

describe('r/xcloud gamepad navigation & virtual-keyboard guard fixes', () => {
    test('horizontal D-pad in a category strip stays on that strip and never drops to tall game tiles below', () => {
        const strip = { id: 'strip' } as unknown as HTMLElement
        const makeEl = (id: string, left: number, top: number, width: number, height: number, inStrip: boolean) => ({
            id,
            getBoundingClientRect: () => boxRect(left, top, width, height),
            closest: (sel: string) => (inStrip && sel.includes('[data-gamepad-strip]') ? strip : null),
            contains: () => false,
        } as unknown as HTMLElement)

        const allBtn = makeEl('all', 40, 200, 70, 32, true)
        const actionBtn = makeEl('action', 120, 200, 130, 32, true)
        const shooterBtn = makeEl('shooter', 260, 200, 90, 32, true)
        const tile1 = makeEl('tile1', 20, 250, 145, 155, false)
        const tile2 = makeEl('tile2', 181, 250, 145, 155, false)
        const tile3 = makeEl('tile3', 342, 250, 145, 155, false)
        const elements = [allBtn, actionBtn, shooterBtn, tile1, tile2, tile3]

        expect(closestInDirection(allBtn, elements, 'right')).toBe(actionBtn)
        expect(closestInDirection(actionBtn, elements, 'right')).toBe(shooterBtn)
        // At the right end of the category strip, pressing right must NOT drop to tile3 below
        expect(closestInDirection(shooterBtn, elements, 'right')).toBeUndefined()
    })

    test('vertical D-pad steps sequentially band-by-band in Settings without skipping intermediate sections', () => {
        const makeEl = (id: string, left: number, top: number, width: number, height: number) => ({
            id,
            getBoundingClientRect: () => boxRect(left, top, width, height),
            closest: () => null,
            contains: () => false,
        } as unknown as HTMLElement)

        const profileSelect = makeEl('profile', 500, 100, 200, 36)
        const bitrateSlider = makeEl('bitrate', 250, 170, 200, 24)
        // A checkbox on row 3 that is horizontally offset from profileSelect
        const nonEntitledCheckbox = makeEl('checkbox', 500, 230, 16, 16)
        // A later select aligned with bitrateSlider that used to steal vertical focus
        const codecSelect = makeEl('codec', 250, 310, 200, 36)
        const elements = [profileSelect, bitrateSlider, nonEntitledCheckbox, codecSelect]

        expect(closestInVerticalBand(profileSelect, elements, 'down')).toBe(bitrateSlider)
        expect(closestInVerticalBand(bitrateSlider, elements, 'down')).toBe(nonEntitledCheckbox)
        expect(closestInVerticalBand(nonEntitledCheckbox, elements, 'down')).toBe(codecSelect)
    })

    test('vertical D-pad inside ScrollGrid stays within grid rows instead of jumping to a sticky bar', () => {
        const stickyBar = {} as unknown as HTMLElement
        const grid = {
            contains: (el: any) => el?.__inGrid === true,
        } as unknown as HTMLElement
        const makeGridEl = (id: string, left: number, top: number, width: number, height: number, inGrid: boolean) => ({
            id,
            __inGrid: inGrid,
            getBoundingClientRect: () => boxRect(left, top, width, height),
            closest: (sel: string) => {
                if (inGrid && sel === '.component_scrollgrid') return grid
                if (!inGrid && sel.includes('[data-gamepad-strip]')) return stickyBar
                return null
            },
            contains: () => false,
        } as unknown as HTMLElement)

        const stickyCat = makeGridEl('cat', 40, 76, 90, 32, false)
        const row1Tile = makeGridEl('r1', 20, 120, 145, 155, true)
        const row2Tile = makeGridEl('r2', 20, 283, 145, 155, true)
        const row3Tile = makeGridEl('r3', 20, 446, 145, 155, true)
        const elements = [stickyCat, row1Tile, row2Tile, row3Tile]

        expect(closestInDirection(row3Tile, elements, 'up')).toBe(row2Tile)
        expect(closestInDirection(row2Tile, elements, 'up')).toBe(row1Tile)
        // From Row 1 with no grid rows above, Up may reach controls above (outside the grid)
        expect(closestInDirection(row1Tile, [stickyCat, row1Tile, row2Tile], 'up')).toBe(stickyCat)
    })

    test('armGamepadNavInputGuard blocks virtual keyboard popups while browsing and restores attributes on release', () => {
        const attrs = new Map<string, string>([['type', 'number'], ['inputmode', 'numeric']])
        const el: any = {
            tagName: 'INPUT',
            readOnly: false,
            getAttribute: (name: string) => (attrs.has(name) ? attrs.get(name)! : null),
            setAttribute: (name: string, val: string) => attrs.set(name, val),
            removeAttribute: (name: string) => attrs.delete(name),
            hasAttribute: (name: string) => attrs.has(name),
        }

        armGamepadNavInputGuard(el)
        expect(el.readOnly).toBe(true)
        expect(attrs.get('inputmode')).toBe('none')
        expect(attrs.get('virtualkeyboardpolicy')).toBe('manual')
        expect(attrs.get('data-gamepad-nav-guarded')).toBe('1')

        releaseGamepadNavInputGuard(el)
        expect(el.readOnly).toBe(false)
        expect(attrs.get('inputmode')).toBe('numeric')
        expect(attrs.has('virtualkeyboardpolicy')).toBe(false)
        expect(attrs.has('data-gamepad-nav-guarded')).toBe(false)

        // Pre-existing genuinely readOnly inputs must not be modified
        const roAttrs = new Map<string, string>([['type', 'text']])
        const roEl: any = {
            tagName: 'INPUT',
            readOnly: true,
            getAttribute: (name: string) => (roAttrs.has(name) ? roAttrs.get(name)! : null),
            setAttribute: (name: string, val: string) => roAttrs.set(name, val),
            removeAttribute: (name: string) => roAttrs.delete(name),
            hasAttribute: (name: string) => roAttrs.has(name),
        }
        armGamepadNavInputGuard(roEl)
        expect(roAttrs.has('data-gamepad-nav-guarded')).toBe(false)
        releaseGamepadNavInputGuard(roEl)
        expect(roEl.readOnly).toBe(true)
    })

    test('horizontal D-pad moves between Settings sidebar and content even when scrolled/offset', () => {
        const makeSettingsEl = (id: string, left: number, top: number, width: number, height: number, pane: 'menu' | 'content', active = false) => ({
            id,
            getBoundingClientRect: () => boxRect(left, top, width, height),
            closest: (sel: string) => {
                if (pane === 'menu' && sel === '#component_settings_sidebar_menu') return {}
                if (pane === 'content' && sel === '#component_settings_sidebar_content') return {}
                if (active && sel === 'li.active') return {}
                return null
            },
            contains: () => false,
        } as unknown as HTMLElement)

        const menuItem = makeSettingsEl('menu-streaming', 10, 120, 180, 40, 'menu', true)
        const contentCtrl = makeSettingsEl('content-ctrl', 240, 260, 200, 36, 'content')
        const items = [menuItem, contentCtrl]

        expect(closestInDirection(menuItem, items, 'right')).toBe(contentCtrl)
        expect(closestInDirection(contentCtrl, items, 'left')).toBe(menuItem)
    })
})
