// Console-style button legend ("A Select · B Back · …") shown at the bottom of every UI screen
// while a controller is connected. Pure data so it can be unit tested.

import { GAMEPAD_MENU_COMBO_BUTTONS, GamepadMenuShortcutPreset } from './gamepadShortcut'

export type HintButton = 'a' | 'b' | 'x' | 'y' | 'lb' | 'rb' | 'lt' | 'rt' | 'view' | 'menu' | 'ls' | 'rs'

export interface ButtonHint {
    /** Buttons pressed together (a combo shows several glyphs joined by "+"). */
    buttons: HintButton[]
    /** Translation key under `hints.` */
    label: string
    /** Combo must be held rather than pressed. */
    hold?: boolean
    /** Pair such as LB/RB shown as "LB RB" for "previous / next". */
    pair?: boolean
}

const STANDARD_INDEX_TO_BUTTON: Record<number, HintButton> = {
    0: 'a', 1: 'b', 2: 'x', 3: 'y', 4: 'lb', 5: 'rb', 6: 'lt', 7: 'rt', 8: 'view', 9: 'menu', 10: 'ls', 11: 'rs',
}

/** The system-menu combo as hint buttons, or undefined when the shortcut is disabled. */
export function menuComboHint(preset: GamepadMenuShortcutPreset): ButtonHint | undefined {
    const combo = GAMEPAD_MENU_COMBO_BUTTONS[preset] ?? []
    if (combo.length === 0) return undefined
    return { buttons: combo.map((index) => STANDARD_INDEX_TO_BUTTON[index]).filter(Boolean), label: 'menu', hold: true }
}

/** Sent by the library with `detail: true | false` when its search box has a text or stops having it. */
export const SEARCH_FILLED_EVENT = 'xenonstream:search-filled'

/** Route-specific hints. `pathname` is the Next.js route pattern (e.g. `/xcloud/info/[titleid]`). */
export function hintsForRoute(pathname: string, preset: GamepadMenuShortcutPreset, searchFilled = false): ButtonHint[] {
    const hints: ButtonHint[] = [{ buttons: ['a'], label: 'select' }]
    const isRoot = pathname === '/' || pathname === '/home'
    if (!isRoot) hints.push({ buttons: ['b'], label: 'back' })

    if (pathname === '/xcloud/library') {
        hints.push({ buttons: ['y'], label: 'search' })
        if (searchFilled) {
            // Takes the place of these two, which matter less in a short list, so the system menu still fits at 1280 px
            hints.push({ buttons: ['y'], label: 'clearSearch', hold: true })
        } else {
            hints.push({ buttons: ['lb', 'rb'], label: 'category', pair: true })
            hints.push({ buttons: ['lt', 'rt'], label: 'jump', pair: true })
        }
    } else if (pathname === '/xcloud/home') {
        hints.push({ buttons: ['y'], label: 'details' })
    } else if (pathname.startsWith('/settings/')) {
        hints.push({ buttons: ['lb', 'rb'], label: 'page', pair: true })
    }
    // ☰ tapped on a game tile opens its options (Play, Details, Pin to Home).
    if (isRoot || pathname === '/xcloud/library' || pathname === '/xcloud/home') {
        hints.push({ buttons: ['menu'], label: 'options' })
    }

    const combo = menuComboHint(preset)
    if (combo) hints.push(combo)
    return hints
}
