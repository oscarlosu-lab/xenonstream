import {
    clampMenuShortcutHoldMs,
    GamepadComboHoldDetector,
    isGamepadComboPressed,
    normalizeMenuShortcutPreset,
} from '../../shared/gamepadShortcut'
import {
    closestInDirection,
    pickInitialFocusTarget,
    readNavigationInput,
} from '../../renderer/lib/use-gamepad-navigation'

function makePad(pressedIndices: number[], axes: number[] = [0, 0, 0, 0]) {
    const buttons = Array.from({ length: 17 }, (_, i) => ({
        pressed: pressedIndices.includes(i),
        value: pressedIndices.includes(i) ? 1 : 0,
    }))
    return {
        connected: true,
        mapping: 'standard',
        buttons,
        axes,
    }
}

describe('Gamepad shortcut combo & navigation helpers', () => {
    test('normalizes presets and clamps hold duration to [200, 1200] ms', () => {
        expect(normalizeMenuShortcutPreset('lb_rb_menu')).toBe('lb_rb_menu')
        expect(normalizeMenuShortcutPreset('view_menu')).toBe('view_menu')
        expect(normalizeMenuShortcutPreset('lb_rb_view')).toBe('lb_rb_view')
        expect(normalizeMenuShortcutPreset('ls_rs')).toBe('ls_rs')
        expect(normalizeMenuShortcutPreset('disabled')).toBe('disabled')
        expect(normalizeMenuShortcutPreset('invalid')).toBe('lb_rb_menu')

        expect(clampMenuShortcutHoldMs(undefined)).toBe(400)
        expect(clampMenuShortcutHoldMs(50)).toBe(200)
        expect(clampMenuShortcutHoldMs(5000)).toBe(1200)
        expect(clampMenuShortcutHoldMs(650.4)).toBe(650)
    })

    test('GamepadComboHoldDetector triggers once after exact holdMs and resets cleanly on release', () => {
        const detector = new GamepadComboHoldDetector()
        const comboPad = makePad([4, 5, 9]) // LB + RB + Menu

        expect(detector.update([comboPad], 'lb_rb_menu', 400, 1000)).toEqual({
            triggered: false,
            holding: true,
            progress: 0,
        })
        expect(detector.update([comboPad], 'lb_rb_menu', 400, 1399).triggered).toBe(false)

        const hit = detector.update([comboPad], 'lb_rb_menu', 400, 1400)
        expect(hit).toEqual({ triggered: true, holding: true, progress: 1 })

        // Still holding must not re-trigger
        expect(detector.update([comboPad], 'lb_rb_menu', 400, 1800)).toEqual({
            triggered: false,
            holding: true,
            progress: 1,
        })

        // Release resets state
        expect(detector.update([makePad([])], 'lb_rb_menu', 400, 1900)).toEqual({
            triggered: false,
            holding: false,
            progress: 0,
        })

        // Re-hold triggers again
        expect(detector.update([comboPad], 'lb_rb_menu', 400, 2000).triggered).toBe(false)
        expect(detector.update([comboPad], 'lb_rb_menu', 400, 2400).triggered).toBe(true)
    })

    test('supports all presets and suppresses LB/RB page-flip when combo uses LB/RB', () => {
        expect(isGamepadComboPressed(makePad([8, 9]), 'view_menu')).toBe(true)
        expect(isGamepadComboPressed(makePad([4, 5, 8]), 'lb_rb_view')).toBe(true)
        expect(isGamepadComboPressed(makePad([10, 11]), 'ls_rs')).toBe(true)
        expect(isGamepadComboPressed(makePad([4, 5, 9]), 'disabled')).toBe(false)

        // Single RB flips page, but LB+RB together suppresses page flip
        expect(readNavigationInput(makePad([5]) as any, 'lb_rb_menu')).toBe('page_next')
        expect(readNavigationInput(makePad([4]) as any, 'lb_rb_menu')).toBe('page_prev')
        expect(readNavigationInput(makePad([4, 5]) as any, 'lb_rb_menu')).toBeUndefined()
        expect(readNavigationInput(makePad([1]) as any, 'lb_rb_menu')).toBe('back')
    })

    test('pickInitialFocusTarget prefers body initial-focus / non-breadcrumb over header actionBarLogo', () => {
        const logo: any = { id: 'actionBarLogo', hasAttribute: () => false, closest: () => null }
        const headerLink: any = { id: 'hdr-xcloud', hasAttribute: () => false, closest: () => null }
        const breadcrumb: any = { id: 'bc-1', hasAttribute: () => false, closest: (s: string) => (s === '.component_breadcrumbbar' ? {} : null) }
        const searchInput: any = { id: 'search', hasAttribute: () => false, closest: () => null }
        const firstTile: any = { id: 'tile-0', hasAttribute: (a: string) => a === 'data-gamepad-initial-focus', closest: () => null }

        const bodyContainer: any = {
            contains: (el: any) => el === breadcrumb || el === searchInput || el === firstTile,
        }
        const mockDoc: any = {
            getElementById: (id: string) => (id === 'app_body_container' ? bodyContainer : null),
        }

        const picked = pickInitialFocusTarget([logo, headerLink, breadcrumb, searchInput, firstTile], null, mockDoc)
        expect(picked).toBe(firstTile)

        // Inside modal, strictly picks modal element
        const modalBtn: any = { id: 'modal-close', hasAttribute: (a: string) => a === 'data-gamepad-initial-focus' }
        const modalScope: any = { id: 'xenonstream_system_menu' }
        expect(pickInitialFocusTarget([modalBtn], modalScope, mockDoc)).toBe(modalBtn)
    })

    test('closestInDirection navigates across 2D Game Pass grid and reaches top/bottom regions without dead zones', () => {
        const mkEl = (id: string, left: number, top: number, width: number, height: number): any => ({
            id,
            getBoundingClientRect: () => ({
                left,
                top,
                width,
                height,
                right: left + width,
                bottom: top + height,
            }),
        })

        const search = mkEl('search', 700, 120, 220, 36)
        const tile0 = mkEl('tile0', 100, 200, 140, 140)
        const tile1 = mkEl('tile1', 270, 200, 140, 140)
        const tile2 = mkEl('tile2', 440, 200, 140, 140)
        const prevBtn = mkEl('prev', 320, 420, 90, 32)
        const all = [search, tile0, tile1, tile2, prevBtn]

        expect(closestInDirection(tile0, all, 'right')).toBe(tile1)
        expect(closestInDirection(tile1, all, 'right')).toBe(tile2)
        expect(closestInDirection(tile2, all, 'left')).toBe(tile1)
        // Moving UP from tile2 reaches search input even though horizontally offset
        expect(closestInDirection(tile2, all, 'up')).toBe(search)
        // Moving DOWN from tile1 reaches pagination button
        expect(closestInDirection(tile1, all, 'down')).toBe(prevBtn)
    })
})
