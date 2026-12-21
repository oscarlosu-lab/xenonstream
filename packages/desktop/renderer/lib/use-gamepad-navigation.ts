import { useEffect } from 'react'
import { GAMEPAD_MENU_COMBO_BUTTONS, GamepadMenuShortcutPreset } from '../../shared/gamepadShortcut'
import { readRtHold, RtHoldState } from '../../shared/letterWheel'

export type Direction = 'up' | 'down' | 'left' | 'right'
export type NavigationInput = Direction | 'activate' | 'back' | 'details' | 'page_prev' | 'page_next' | 'filter_prev' | 'filter_next'

/** Fired on the focused element when ☰ is tapped on its own (tile options, like the console). */
export const GAMEPAD_OPTIONS_EVENT = 'xenonstream:gamepad-options'
/** Longer presses belong to the held system-menu combo, not to a tap. */
export const MENU_TAP_MAX_MS = 500
// LB, RB, View, LS, RS: any of these with ☰ means a combo, never a tap.
const MENU_COMBO_PARTNERS = [4, 5, 8, 10, 11]

export interface MenuTapState { downAt?: number, clean: boolean }

/** Tracks ☰ across polls; true on the release of a short press made with no combo partner held. */
export function readMenuTap(state: MenuTapState, gamepad: Gamepad | undefined, now: number): boolean {
    const menu = Boolean(gamepad?.buttons[9]?.pressed)
    const partner = MENU_COMBO_PARTNERS.some((index) => Boolean(gamepad?.buttons[index]?.pressed))
    if (menu) {
        if (state.downAt === undefined) {
            state.downAt = now
            state.clean = !partner
        } else if (partner || now - state.downAt > MENU_TAP_MAX_MS) {
            state.clean = false
        }
        return false
    }
    const tapped = state.downAt !== undefined && state.clean && now - state.downAt <= MENU_TAP_MAX_MS
    state.downAt = undefined
    state.clean = false
    return tapped
}

/** Event fired on LT / RT so pages with a filter bar (e.g. the catalog categories) can cycle it. */
export const GAMEPAD_FILTER_EVENT = 'xenonstream:gamepad-filter'
/** Fired when RT is held on a page hosting the radial A-Z letter wheel. */
export const GAMEPAD_LETTER_WHEEL_OPEN_EVENT = 'xenonstream:gamepad-letter-wheel-open'
/** Fired when RT is released after opening the radial A-Z letter wheel. */
export const GAMEPAD_LETTER_WHEEL_RELEASE_EVENT = 'xenonstream:gamepad-letter-wheel-release'
/** Fired when a letter is chosen in the wheel so closing the modal does not restore/scroll back to the old tile. */
export const GAMEPAD_LETTER_WHEEL_COMMIT_EVENT = 'xenonstream:gamepad-letter-wheel-commit'
/** Marks pages that opt into the hold-RT radial A-Z letter wheel. */
export const GAMEPAD_LETTER_WHEEL_HOST_SELECTOR = '[data-gamepad-letter-wheel-host]'
/** Attribute placed on the radial wheel dialog so it exclusively handles stick / D-pad / A / B. */
export const GAMEPAD_LETTER_WHEEL_MODAL_ATTR = 'data-letter-wheel-modal'
/** Search boxes marked with this attribute are focused by `Y`; `B` clears them and returns to the grid. */
export const GAMEPAD_SEARCH_SELECTOR = '[data-gamepad-search]'
/** Pages ask the navigation hook to move the gamepad focus to an element (e.g. the first title after a filter change). */
export const GAMEPAD_FOCUS_REQUEST_EVENT = 'xenonstream:gamepad-focus-request'
/** Holding Y this long clears the search instead of opening it. */
export const SEARCH_CLEAR_HOLD_MS = 600
/** After clearing a search, how long to wait for the list to come back before giving up on moving the focus to it. */
const GRID_RETURN_WAIT_MS = 3000

export interface SearchHoldState { since: number, done: boolean }

/** What a press of Y on a filled search box means so far: a tap on release, or a hold once (then nothing more). */
export function readSearchHold(state: SearchHoldState, held: boolean, now: number): 'wait' | 'tap' | 'hold' | 'over' {
    if (!held) return state.done ? 'over' : 'tap'
    if (state.done || now - state.since < SEARCH_CLEAR_HOLD_MS) return 'wait'
    state.done = true
    return 'hold'
}

const TRIGGER_THRESHOLD = 0.5

export interface GamepadNavigationOptions {
    routeKey?: string
    onBack?: () => void
    menuShortcutPreset?: GamepadMenuShortcutPreset
    suppressAutoFocus?: boolean
    /** Directions already held when navigation turns on do nothing until they are let go. Buttons never do. */
    ignoreHeldInput?: boolean
}

function isSingleShot(input: NavigationInput): boolean {
    return input !== 'up' && input !== 'down' && input !== 'left' && input !== 'right'
}

/**
 * True while an input that was already down when navigation (re)started must be ignored. The press that
 * opened a screen is often still held when the next one appears: it must not act there too.
 */
export function ignoresCarriedInput(input: NavigationInput | undefined, ignoreDirections: boolean): boolean {
    return input !== undefined && (ignoreDirections || isSingleShot(input))
}

const FOCUSABLE_SELECTOR = 'a[href], button, input, select, textarea, [tabindex]'
const FOCUS_MARKER = 'data-gamepad-focus'
const STICK_THRESHOLD = 0.6
/** Right stick dead zone and scroll speed (pixels per 32 ms poll at full deflection). */
const SCROLL_STICK_DEADZONE = 0.25
const SCROLL_STICK_SPEED = 28
/** How long a fresh page keeps retrying its initial focus while content is still loading. */
export const INITIAL_FOCUS_RETRY_WINDOW_MS = 2500
const INITIAL_FOCUS_RETRY_DELAY_MS = 120
const TEXT_ENTRY_INPUT_TYPES = ['text', 'search', 'email', 'url', 'tel', 'password', 'number', '']

const NAV_GUARDED_ATTR = 'data-gamepad-nav-guarded'
const PREV_INPUTMODE_ATTR = 'data-gamepad-prev-inputmode'
const PREV_VKP_ATTR = 'data-gamepad-prev-vkp'

/** True for elements where the user types text (B leaves them instead of navigating back). */
export function isTextEntryElement(element: Element | null | undefined): boolean {
    if (!element) return false
    if (element.tagName === 'TEXTAREA') return true
    if (element.tagName !== 'INPUT') return false
    const type = ((element as HTMLInputElement).getAttribute('type') ?? '').toLowerCase()
    return TEXT_ENTRY_INPUT_TYPES.indexOf(type) !== -1
}

/**
 * Prevent OS / touch virtual keyboards (Windows, SteamOS) from opening merely because gamepad
 * focus passed over a text or number input. Cleared as soon as the user confirms (`A`/`Y`) or interacts.
 */
export function armGamepadNavInputGuard(element: HTMLElement | null | undefined): void {
    if (!element || !isTextEntryElement(element)) return
    const input = element as HTMLInputElement | HTMLTextAreaElement
    if (input.readOnly && !input.hasAttribute(NAV_GUARDED_ATTR)) return
    if (!input.hasAttribute(NAV_GUARDED_ATTR)) {
        const prevMode = input.getAttribute('inputmode')
        if (prevMode !== null) input.setAttribute(PREV_INPUTMODE_ATTR, prevMode)
        const prevVkp = input.getAttribute('virtualkeyboardpolicy')
        if (prevVkp !== null) input.setAttribute(PREV_VKP_ATTR, prevVkp)
        input.setAttribute(NAV_GUARDED_ATTR, '1')
    }
    input.readOnly = true
    input.setAttribute('inputmode', 'none')
    input.setAttribute('virtualkeyboardpolicy', 'manual')
}

export function releaseGamepadNavInputGuard(element: HTMLElement | null | undefined): void {
    if (!element || typeof element.hasAttribute !== 'function' || !element.hasAttribute(NAV_GUARDED_ATTR)) return
    const input = element as HTMLInputElement | HTMLTextAreaElement
    input.removeAttribute(NAV_GUARDED_ATTR)
    input.readOnly = false
    if (input.hasAttribute(PREV_INPUTMODE_ATTR)) {
        input.setAttribute('inputmode', input.getAttribute(PREV_INPUTMODE_ATTR) ?? '')
        input.removeAttribute(PREV_INPUTMODE_ATTR)
    } else {
        input.removeAttribute('inputmode')
    }
    if (input.hasAttribute(PREV_VKP_ATTR)) {
        input.setAttribute('virtualkeyboardpolicy', input.getAttribute(PREV_VKP_ATTR) ?? '')
        input.removeAttribute(PREV_VKP_ATTR)
    } else {
        input.removeAttribute('virtualkeyboardpolicy')
    }
}

/** Vertical/horizontal scroll delta from the right stick, or undefined inside the dead zone. */
export function readScrollStick(gamepad: Gamepad): { dx: number, dy: number } | undefined {
    const x = gamepad.axes[2] ?? 0
    const y = gamepad.axes[3] ?? 0
    const shape = (v: number) => {
        const a = Math.abs(v)
        if (a < SCROLL_STICK_DEADZONE) return 0
        const n = (a - SCROLL_STICK_DEADZONE) / (1 - SCROLL_STICK_DEADZONE)
        return Math.sign(v) * n * n * SCROLL_STICK_SPEED
    }
    const dx = shape(x)
    const dy = shape(y)
    if (dx === 0 && dy === 0) return undefined
    return { dx, dy }
}

/** Decide whether an empty or unfocused page should try its initial focus again shortly. */
export function shouldRetryInitialFocus(elapsedMs: number, itemCount: number, hasValidFocus: boolean, userInteracted: boolean): boolean {
    if (userInteracted || hasValidFocus) return false
    return itemCount === 0 && elapsedMs < INITIAL_FOCUS_RETRY_WINDOW_MS
}

export function scrollAppBodyToTop(): void {
    if (typeof document !== 'undefined') {
        const body = document.getElementById('app_body')
        if (body) {
            if (typeof body.scrollTo === 'function') body.scrollTo({ top: 0 })
            body.scrollTop = 0
        }
    }
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0 })
    }
}

export function ensureElementVisibleInScrollContainer(element: HTMLElement): void {
    if (typeof document === 'undefined' || typeof element.getBoundingClientRect !== 'function') {
        return
    }
    const container = findScrollContainer(element)
    if (!container || container.scrollHeight <= container.clientHeight + 1) {
        return
    }
    const containerRect = container.id === 'app_body'
        ? { top: 0, bottom: typeof window !== 'undefined' ? window.innerHeight : container.clientHeight }
        : container.getBoundingClientRect()

    let safeTop = containerRect.top + 8
    let safeBottom = containerRect.bottom - 8

    if (container.id === 'app_body') {
        const header = document.getElementById('component_header')
        if (header && !header.classList.contains('disabled')) {
            const rect = header.getBoundingClientRect()
            if (rect.height > 0) safeTop = Math.max(safeTop, rect.bottom + 8)
        }
        const breadcrumb = document.querySelector<HTMLElement>('.component_breadcrumbbar')
        if (
            breadcrumb &&
            !element.closest?.('.component_breadcrumbbar') &&
            !element.closest?.('.catalogfilters_stickybar')
        ) {
            const rect = breadcrumb.getBoundingClientRect()
            if (rect.height > 0) safeTop = Math.max(safeTop, rect.bottom + 8)
        }
        const stickyBar = document.querySelector<HTMLElement>('.catalogfilters_stickybar')
        if (stickyBar && Boolean(element.closest?.('.component_scrollgrid'))) {
            const rect = stickyBar.getBoundingClientRect()
            if (rect.height > 0) safeTop = Math.max(safeTop, rect.bottom + 12)
        }
        const hints = document.querySelector<HTMLElement>('.component_buttonhints')
        if (hints) {
            const rect = hints.getBoundingClientRect()
            if (rect.height > 0) safeBottom = Math.min(safeBottom, rect.top - 10)
        }
    }

    const elRect = element.getBoundingClientRect()
    if (elRect.height <= 0) {
        return
    }

    if (elRect.top < safeTop) {
        const nextTop = Math.max(0, container.scrollTop - (safeTop - elRect.top + 10))
        container.scrollTop = nextTop <= 56 ? 0 : nextTop
    } else if (elRect.bottom > safeBottom) {
        const maxTop = Math.max(0, container.scrollHeight - container.clientHeight)
        container.scrollTop = Math.min(maxTop, container.scrollTop + (elRect.bottom - safeBottom + 10))
    }
}

function findScrollContainer(start: Element | null): HTMLElement | null {
    let node: Element | null = start
    while (node && node !== document.body && node !== document.documentElement) {
        const el = node as HTMLElement
        if (typeof getComputedStyle === 'function') {
            const style = getComputedStyle(el)
            const oy = style.overflowY
            if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 1) {
                return el
            }
        }
        node = node.parentElement
    }
    return document.getElementById('app_body') ?? (document.scrollingElement as HTMLElement | null)
}

function isComboHeldForBumper(gamepad: Gamepad, preset?: GamepadMenuShortcutPreset): boolean {
    if (!preset || preset === 'disabled') {
        return false
    }
    const combo = GAMEPAD_MENU_COMBO_BUTTONS[preset]
    if (!combo || combo.length === 0) {
        return false
    }
    const usesLb = combo.indexOf(4) !== -1
    const usesRb = combo.indexOf(5) !== -1
    if (!usesLb && !usesRb) {
        return false
    }
    // If both LB & RB are pressed, or Menu/View is also held, suppress LB/RB page-flip
    const lb = Boolean(gamepad.buttons[4]?.pressed)
    const rb = Boolean(gamepad.buttons[5]?.pressed)
    const view = Boolean(gamepad.buttons[8]?.pressed)
    const menu = Boolean(gamepad.buttons[9]?.pressed)
    return (lb && rb) || ((lb || rb) && (view || menu))
}

export function readNavigationInput(
    gamepad: Gamepad,
    menuShortcutPreset?: GamepadMenuShortcutPreset,
): NavigationInput | undefined {
    if (gamepad.buttons[0]?.pressed) return 'activate'
    if (gamepad.buttons[1]?.pressed) return 'back'
    if (gamepad.buttons[3]?.pressed) return 'details'
    if (!isComboHeldForBumper(gamepad, menuShortcutPreset)) {
        if (gamepad.buttons[4]?.pressed) return 'page_prev'
        if (gamepad.buttons[5]?.pressed) return 'page_next'
    }
    const lt = gamepad.buttons[6]
    const rt = gamepad.buttons[7]
    if (lt?.pressed || (lt?.value ?? 0) >= TRIGGER_THRESHOLD) return 'filter_prev'
    if (rt?.pressed || (rt?.value ?? 0) >= TRIGGER_THRESHOLD) return 'filter_next'
    if (gamepad.buttons[12]?.pressed) return 'up'
    if (gamepad.buttons[13]?.pressed) return 'down'
    if (gamepad.buttons[14]?.pressed) return 'left'
    if (gamepad.buttons[15]?.pressed) return 'right'

    const [x = 0, y = 0] = gamepad.axes
    if (Math.abs(x) > Math.abs(y) && Math.abs(x) >= STICK_THRESHOLD) {
        return x < 0 ? 'left' : 'right'
    }
    if (Math.abs(y) >= STICK_THRESHOLD) return y < 0 ? 'up' : 'down'
    return undefined
}

export function getActiveModalScope(doc: Document = document): HTMLElement | null {
    const dialogs = doc.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')
    if (dialogs.length === 0) {
        return null
    }
    return dialogs[dialogs.length - 1]
}

function isClippedByOverflowHidden(element: HTMLElement): boolean {
    if (typeof element.getBoundingClientRect !== 'function') {
        return false
    }
    const rect = element.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) {
        return true
    }
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2

    let parent = element.parentElement
    while (parent && parent !== document.body && parent !== document.documentElement) {
        if (typeof getComputedStyle === 'function') {
            const style = getComputedStyle(parent)
            const ox = style.overflowX || style.overflow
            const oy = style.overflowY || style.overflow
            if (ox === 'hidden' || oy === 'hidden') {
                const pRect = parent.getBoundingClientRect()
                if (ox === 'hidden' && (cx < pRect.left || cx > pRect.right)) {
                    return true
                }
                if (oy === 'hidden' && (cy < pRect.top || cy > pRect.bottom)) {
                    return true
                }
            }
        }
        parent = parent.parentElement
    }
    return false
}

export function findFocusableElements(root?: ParentNode | null): HTMLElement[] {
    if (typeof document === 'undefined') {
        return []
    }
    const scope = root ?? getActiveModalScope(document) ?? document
    const candidates = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    return candidates.filter((element) => {
        if (element.tabIndex < 0) return false
        // Secondary mouse/keyboard affordances (tile info icon, copy console id) are reachable by other buttons on a pad.
        if (element.hasAttribute('data-gamepad-skip')) return false
        if (element.matches(':disabled, [aria-disabled="true"]')) return false
        if (element.closest('[inert], [aria-hidden="true"]')) return false
        if (typeof element.getClientRects === 'function' && element.getClientRects().length === 0) return false
        if (typeof getComputedStyle === 'function') {
            const style = getComputedStyle(element)
            if (style.visibility !== 'visible' || style.display === 'none') return false
        }
        // Deduplicate <a href><button>...</button></a> nested pairs
        if (element.tagName === 'BUTTON' && element.parentElement?.closest('a[href]')) {
            return false
        }
        if (isClippedByOverflowHidden(element)) {
            return false
        }
        return true
    })
}

export function pickInitialFocusTarget(
    items: HTMLElement[],
    modalScope: HTMLElement | null,
    doc: Document = document,
): HTMLElement | undefined {
    if (items.length === 0) {
        return undefined
    }

    if (modalScope) {
        const modalMarked = items.find((el) => el.hasAttribute('data-gamepad-initial-focus'))
        return modalMarked ?? items[0]
    }

    const bodyContainer = doc.getElementById('app_body_container')
    if (bodyContainer) {
        const inBody = items.filter((el) => bodyContainer.contains(el))
        if (inBody.length > 0) {
            const marked = inBody.find((el) => el.hasAttribute('data-gamepad-initial-focus'))
            if (marked) return marked

            const nonBreadcrumb = inBody.find((el) => !el.closest('.component_breadcrumbbar'))
            if (nonBreadcrumb) return nonBreadcrumb

            return inBody[0]
        }
    }

    const markedGlobal = items.find((el) => el.hasAttribute('data-gamepad-initial-focus'))
    if (markedGlobal) return markedGlobal

    const nonLogo = items.find((el) => el.id !== 'actionBarLogo')
    return nonLogo ?? items[0]
}

const ROW_SELECTOR = '[data-gamepad-row]'

function rowOf(element: HTMLElement): HTMLElement | null {
    return typeof element.closest === 'function' ? element.closest<HTMLElement>(ROW_SELECTOR) : null
}

/**
 * Console-style vertical move on pages made of horizontal rows: go to the next band in that
 * direction (a whole row of tiles, or a line of loose controls), then take its item nearest
 * horizontally. Returns undefined when the page has no rows, so other screens keep the
 * generic spatial search.
 */
export function closestInRows(
    from: HTMLElement,
    elements: HTMLElement[],
    direction: 'up' | 'down',
): HTMLElement | undefined {
    const fromRow = rowOf(from)
    if (!fromRow && !elements.some((element) => rowOf(element))) return undefined

    const origin = (fromRow ?? from).getBoundingClientRect()
    const originCx = from.getBoundingClientRect().left + from.getBoundingClientRect().width / 2
    const down = direction === 'down'
    // Loose controls whose edges are this close count as one line (Play / power / refresh).
    const BAND_SLACK = 24

    const candidates: { element: HTMLElement, band: HTMLElement | null, gap: number, cx: number }[] = []
    for (let i = 0; i < elements.length; i++) {
        const element = elements[i]
        if (element === from) continue
        const row = rowOf(element)
        if (fromRow && row === fromRow) continue
        const rect = element.getBoundingClientRect()
        const bandRect = (row ?? element).getBoundingClientRect()
        const gap = down ? bandRect.top - origin.bottom : origin.top - bandRect.bottom
        // Must start past the middle of where we are, in the direction of travel.
        const centerForward = down
            ? (rect.top + rect.height / 2) - (origin.top + origin.height / 2)
            : (origin.top + origin.height / 2) - (rect.top + rect.height / 2)
        if (centerForward <= 1) continue
        candidates.push({ element, band: row, gap, cx: rect.left + rect.width / 2 })
    }
    if (candidates.length === 0) return undefined

    // Rows scrolled out of view are still nearer than the header: finish the page body first.
    const body = typeof document !== 'undefined' ? document.getElementById('app_body_container') : null
    if (body && body.contains(from)) {
        const inBody = candidates.filter((candidate) => body.contains(candidate.element))
        if (inBody.length > 0) candidates.splice(0, candidates.length, ...inBody)
    }

    let nearest = candidates[0]
    for (const candidate of candidates) {
        if (candidate.gap < nearest.gap) nearest = candidate
    }
    const inBand = candidates.filter((candidate) => nearest.band
        ? candidate.band === nearest.band
        : !candidate.band && candidate.gap <= nearest.gap + BAND_SLACK)

    let best = inBand[0]
    for (const candidate of inBand) {
        if (Math.abs(candidate.cx - originCx) < Math.abs(best.cx - originCx)) best = candidate
    }
    return best.element
}

function horizontalStripOf(element: HTMLElement): HTMLElement | null {
    return typeof element.closest === 'function'
        ? element.closest<HTMLElement>('[data-gamepad-strip], [role="radiogroup"], .component_titlerow_scroller')
        : null
}

function verticalScopeOf(element: HTMLElement): HTMLElement | null {
    if (typeof element.closest !== 'function') return null
    return element.closest<HTMLElement>('.component_scrollgrid')
        ?? element.closest<HTMLElement>('#component_settings_sidebar_menu')
        ?? element.closest<HTMLElement>('#component_settings_sidebar_content')
        ?? element.closest<HTMLElement>('#app_sidebar')
}

/**
 * Band-by-band vertical move for pages without `[data-gamepad-row]` (Settings, Library bars + ScrollGrid).
 * Prevents narrow/offset controls on the immediate next line from being skipped by a distant aligned control.
 */
export function closestInVerticalBand(
    from: HTMLElement,
    elements: HTMLElement[],
    direction: 'up' | 'down',
): HTMLElement | undefined {
    const origin = from.getBoundingClientRect()
    const originCx = origin.left + origin.width / 2
    const originCy = origin.top + origin.height / 2
    const down = direction === 'down'
    const BAND_SLACK = 20

    const strict: { element: HTMLElement; rect: DOMRect; gap: number; sideGap: number; cxDiff: number }[] = []
    const fallback: { element: HTMLElement; rect: DOMRect; gap: number; sideGap: number; cxDiff: number }[] = []

    for (let i = 0; i < elements.length; i++) {
        const element = elements[i]
        if (element === from) continue
        const rect = element.getBoundingClientRect()
        const rectCy = rect.top + rect.height / 2
        const centerForward = (rectCy - originCy) * (down ? 1 : -1)
        if (centerForward <= Math.max(origin.height / 2, 4)) continue

        const gap = down ? Math.max(0, rect.top - origin.bottom) : Math.max(0, origin.top - rect.bottom)
        const hOverlap = Math.min(origin.right, rect.right) - Math.max(origin.left, rect.left)
        const sideGap = hOverlap >= 0 ? 0 : -hOverlap
        const cxDiff = Math.abs((rect.left + rect.width / 2) - originCx)
        const entry = { element, rect, gap, sideGap, cxDiff }

        const isStrictlyAhead = down ? rect.top >= origin.bottom - 6 : rect.bottom <= origin.top + 6
        if (isStrictlyAhead) {
            strict.push(entry)
        } else {
            fallback.push(entry)
        }
    }

    let pool = strict.length > 0 ? strict : fallback
    if (pool.length === 0) return undefined

    const fromScope = verticalScopeOf(from)
    if (fromScope) {
        const inScope = pool.filter((candidate) => fromScope.contains(candidate.element))
        if (inScope.length > 0) {
            pool = inScope
        }
    }

    const body = typeof document !== 'undefined' ? document.getElementById('app_body_container') : null
    if (body && body.contains(from)) {
        const inBody = pool.filter((candidate) => body.contains(candidate.element))
        if (inBody.length > 0) {
            const fromBreadcrumb = Boolean(from.closest?.('.component_breadcrumbbar'))
            const inFlowBody = !fromBreadcrumb
                ? inBody.filter((candidate) => !candidate.element.closest?.('.component_breadcrumbbar'))
                : inBody
            pool = inFlowBody.length > 0 ? inFlowBody : inBody
        }
    }

    let minGap = Infinity
    for (const candidate of pool) {
        if (candidate.gap < minGap) minGap = candidate.gap
    }

    const inBand = pool.filter((candidate) => candidate.gap <= minGap + BAND_SLACK)
    let best = inBand[0]
    for (const candidate of inBand) {
        if (candidate.sideGap !== best.sideGap) {
            if (candidate.sideGap < best.sideGap) best = candidate
        } else if (candidate.cxDiff < best.cxDiff) {
            best = candidate
        }
    }
    return best.element
}

export function closestInDirection(
    from: HTMLElement,
    elements: HTMLElement[],
    direction: Direction,
): HTMLElement | undefined {
    if (direction === 'up' || direction === 'down') {
        const inRows = closestInRows(from, elements, direction)
        if (inRows) return inRows
        return closestInVerticalBand(from, elements, direction)
    }

    const origin = from.getBoundingClientRect()
    const originCx = origin.left + origin.width / 2
    const originCy = origin.top + origin.height / 2
    const sign = direction === 'left' ? -1 : 1
    const fromCard = typeof from.closest === 'function' ? from.closest('.component_gametitle') : null
    const fromStrip = horizontalStripOf(from)

    if (fromStrip) {
        let bestInStrip: HTMLElement | undefined
        let bestInStripScore = Infinity
        for (let i = 0; i < elements.length; i++) {
            const element = elements[i]
            if (element === from || horizontalStripOf(element) !== fromStrip) continue
            const rect = element.getBoundingClientRect()
            const dx = rect.left + rect.width / 2 - originCx
            const forward = dx * sign
            if (forward <= 1) continue
            const overlap = Math.min(origin.bottom, rect.bottom) - Math.max(origin.top, rect.top)
            const sideGap = overlap >= 0 ? 0 : -overlap
            if (sideGap > Math.max(origin.height, 24)) continue
            const dy = Math.abs(rect.top + rect.height / 2 - originCy)
            const score = forward + 2 * sideGap + 0.5 * dy
            if (score < bestInStripScore) {
                bestInStripScore = score
                bestInStrip = element
            }
        }
        if (bestInStrip) return bestInStrip
    }

    let bestOverlap: HTMLElement | undefined
    let bestOverlapScore = Infinity
    let bestNear: HTMLElement | undefined
    let bestNearScore = Infinity
    const nearTolerance = Math.max(origin.height * 0.6, 20)

    for (let i = 0; i < elements.length; i++) {
        const element = elements[i]
        if (element === from) continue
        if (fromCard && fromCard.contains(element)) continue

        const rect = element.getBoundingClientRect()
        const dx = rect.left + rect.width / 2 - originCx
        const dy = rect.top + rect.height / 2 - originCy
        const forward = dx * sign
        if (forward <= 1) continue

        const overlap = Math.min(origin.bottom, rect.bottom) - Math.max(origin.top, rect.top)
        const sideGap = overlap >= 0 ? 0 : -overlap
        const centerSide = Math.abs(dy)

        if (sideGap === 0) {
            const score = forward + 0.25 * centerSide
            if (score < bestOverlapScore) {
                bestOverlapScore = score
                bestOverlap = element
            }
        } else if (!fromStrip && sideGap <= nearTolerance) {
            const score = forward + 2.5 * sideGap + 0.25 * centerSide
            if (score < bestNearScore) {
                bestNearScore = score
                bestNear = element
            }
        }
    }

    const direct = bestOverlap ?? bestNear
    if (direct || fromStrip || typeof from.closest !== 'function') {
        return direct
    }

    // Settings sidebar <-> content fallback when the adjacent panel is scrolled or vertically offset.
    const isRtl = typeof document !== 'undefined' && document.documentElement?.dir === 'rtl'
    const towardContent = isRtl ? direction === 'left' : direction === 'right'
    const menuEl = from.closest('#component_settings_sidebar_menu')
    const contentEl = from.closest('#component_settings_sidebar_content')
    if (menuEl && towardContent) {
        const docContent = typeof document !== 'undefined' ? document.getElementById('component_settings_sidebar_content') : null
        const inContent = elements.filter((el) => el !== from && (docContent ? docContent.contains(el) : el.closest?.('#component_settings_sidebar_content')))
        if (inContent.length > 0) {
            let best = inContent[0]
            let bestDy = Math.abs((best.getBoundingClientRect().top + best.getBoundingClientRect().height / 2) - originCy)
            for (const candidate of inContent) {
                const r = candidate.getBoundingClientRect()
                const dy = Math.abs((r.top + r.height / 2) - originCy)
                if (dy < bestDy) {
                    bestDy = dy
                    best = candidate
                }
            }
            return best
        }
    } else if (contentEl && !towardContent) {
        const docMenu = typeof document !== 'undefined' ? document.getElementById('component_settings_sidebar_menu') : null
        const inMenu = elements.filter((el) => el !== from && (docMenu ? docMenu.contains(el) : el.closest?.('#component_settings_sidebar_menu')))
        if (inMenu.length > 0) {
            const activeItem = inMenu.find((el) => el.closest?.('li.active'))
            if (activeItem) return activeItem
            let best = inMenu[0]
            let bestDy = Math.abs((best.getBoundingClientRect().top + best.getBoundingClientRect().height / 2) - originCy)
            for (const candidate of inMenu) {
                const r = candidate.getBoundingClientRect()
                const dy = Math.abs((r.top + r.height / 2) - originCy)
                if (dy < bestDy) {
                    bestDy = dy
                    best = candidate
                }
            }
            return best
        }
    }

    return undefined
}

export function adjustRangeInput(input: HTMLInputElement, deltaDirection: -1 | 1): boolean {
    const min = input.min !== '' && Number.isFinite(Number(input.min)) ? Number(input.min) : 0
    const max = input.max !== '' && Number.isFinite(Number(input.max)) ? Number(input.max) : 100
    const stepRaw = input.step !== '' && input.step !== 'any' && Number.isFinite(Number(input.step)) ? Number(input.step) : 1
    const step = stepRaw > 0 ? stepRaw : 1
    const current = Number.isFinite(Number(input.value)) ? Number(input.value) : min
    const next = Math.max(min, Math.min(max, Math.round((current + deltaDirection * step) * 10000) / 10000))
    if (next === current) {
        return false
    }
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
    if (descriptor && typeof descriptor.set === 'function') {
        descriptor.set.call(input, String(next))
    } else {
        input.value = String(next)
    }
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
    return true
}

export function clearSearchInput(input: HTMLInputElement): boolean {
    if (input.value === '') {
        return false
    }
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
    if (descriptor && typeof descriptor.set === 'function') {
        descriptor.set.call(input, '')
    } else {
        input.value = ''
    }
    input.dispatchEvent(new Event('input', { bubbles: true }))
    return true
}

export function cycleSelectElement(select: HTMLSelectElement, step: -1 | 1 = 1): boolean {
    const options = Array.from(select.options).filter((opt) => !opt.disabled)
    if (options.length === 0) {
        return false
    }
    const currentIdx = options.findIndex((opt) => opt.value === select.value)
    const nextIdx = currentIdx === -1
        ? 0
        : (currentIdx + step + options.length) % options.length
    const nextValue = options[nextIdx].value
    const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')
    if (descriptor && typeof descriptor.set === 'function') {
        descriptor.set.call(select, nextValue)
    } else {
        select.value = nextValue
    }
    select.dispatchEvent(new Event('change', { bubbles: true }))
    return true
}

export default function useGamepadNavigation(
    enabled: boolean,
    options?: GamepadNavigationOptions,
) {
    const routeKey = options?.routeKey
    const onBack = options?.onBack
    const menuShortcutPreset = options?.menuShortcutPreset
    const suppressAutoFocus = options?.suppressAutoFocus
    const ignoreHeldInput = options?.ignoreHeldInput === true

    useEffect(() => {
        if (!enabled || typeof window === 'undefined' || !navigator.getGamepads) {
            return
        }

        let previous: NavigationInput | undefined
        let waitForRelease = true
        let nextRepeat = 0
        let marked: HTMLElement | undefined
        let pendingRaf = 0
        let lastModalScope: HTMLElement | null = getActiveModalScope(document)
        let focusBeforeModal: HTMLElement | null = null
        let userInteractedSinceRoute = false
        const routeStartedAt = performance.now()
        let retryTimer = 0
        let pendingMutationCheck = 0

        function clearMarker() {
            releaseGamepadNavInputGuard(marked)
            marked?.removeAttribute(FOCUS_MARKER)
            marked = undefined
        }

        function markUserInteraction(event?: Event) {
            userInteractedSinceRoute = true
            const target = event?.target instanceof HTMLElement ? event.target : null
            releaseGamepadNavInputGuard(target)
            releaseGamepadNavInputGuard(document.activeElement instanceof HTMLElement ? document.activeElement : null)
            clearMarker()
        }

        function focusElement(element: HTMLElement, editMode = false) {
            if (marked && marked !== element) {
                releaseGamepadNavInputGuard(marked)
            }
            marked?.removeAttribute(FOCUS_MARKER)
            if (editMode) {
                releaseGamepadNavInputGuard(element)
            } else {
                armGamepadNavInputGuard(element)
            }
            element.focus({ preventScroll: true })
            element.setAttribute(FOCUS_MARKER, '')
            if (typeof element.scrollIntoView === 'function') {
                element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
            }
            ensureElementVisibleInScrollContainer(element)
            marked = element
        }

        function ensureValidFocus(forceBodyPrefer = false) {
            if (suppressAutoFocus) return
            const modalScope = getActiveModalScope(document)
            const items = findFocusableElements(modalScope ?? document)
            if (items.length === 0) {
                if (!retryTimer && shouldRetryInitialFocus(performance.now() - routeStartedAt, 0, false, userInteractedSinceRoute)) {
                    retryTimer = window.setTimeout(() => {
                        retryTimer = 0
                        scheduleInitialFocus(forceBodyPrefer)
                    }, INITIAL_FOCUS_RETRY_DELAY_MS)
                }
                return
            }

            const active = document.activeElement as HTMLElement | null
            const activeInItems = Boolean(active && items.indexOf(active) !== -1)
            const headerEl = document.getElementById('component_header')
            const activeInHeader = Boolean(active && headerEl && headerEl.contains(active))
            const bodyContainer = document.getElementById('app_body_container')
            const preferredInitial = !modalScope && !userInteractedSinceRoute && bodyContainer
                ? items.find((el) => bodyContainer.contains(el) && el.hasAttribute('data-gamepad-initial-focus'))
                : undefined

            if (preferredInitial && active !== preferredInitial) {
                focusElement(preferredInitial)
                return
            }

            if (!activeInItems || (forceBodyPrefer && activeInHeader && !modalScope)) {
                const target = pickInitialFocusTarget(items, modalScope, document)
                if (target) {
                    focusElement(target)
                }
            }
        }

        function scheduleInitialFocus(forceBodyPrefer = false) {
            if (pendingRaf) {
                window.cancelAnimationFrame(pendingRaf)
            }
            pendingRaf = window.requestAnimationFrame(() => {
                pendingRaf = 0
                ensureValidFocus(forceBodyPrefer)
            })
        }

        // Initial focus when enabled or route changes
        scheduleInitialFocus(true)

        const observer = typeof MutationObserver !== 'undefined'
            ? new MutationObserver(() => {
                if (pendingMutationCheck) return
                pendingMutationCheck = window.requestAnimationFrame(() => {
                    pendingMutationCheck = 0
                    onDomChanged()
                })
            })
            : null

        function onDomChanged() {
                const currentModal = getActiveModalScope(document)
                if (currentModal !== lastModalScope) {
                    if (currentModal && !lastModalScope) {
                        const prev = document.activeElement as HTMLElement | null
                        if (prev && prev !== document.body && !currentModal.contains(prev)) {
                            focusBeforeModal = prev
                        }
                    } else if (!currentModal && lastModalScope) {
                        const restoreTarget = focusBeforeModal
                        focusBeforeModal = null
                        lastModalScope = null
                        if (restoreTarget && restoreTarget.isConnected) {
                            const visible = findFocusableElements(document)
                            if (visible.indexOf(restoreTarget) !== -1) {
                                focusElement(restoreTarget)
                                return
                            }
                        }
                    }
                    lastModalScope = currentModal
                    scheduleInitialFocus(true)
                    return
                }

                const modalScope = currentModal
                const items = findFocusableElements(modalScope ?? document)
                const active = document.activeElement as HTMLElement | null
                const bodyContainer = document.getElementById('app_body_container')
                const needsInitialPromotion = !modalScope && !userInteractedSinceRoute && Boolean(
                    bodyContainer && items.find((el) => bodyContainer.contains(el) && el.hasAttribute('data-gamepad-initial-focus') && el !== active)
                )
                if (!active || active === document.body || items.indexOf(active) === -1 || needsInitialPromotion) {
                    scheduleInitialFocus(false)
                }
        }

        if (observer && document.body) {
            observer.observe(document.body, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['class', 'hidden', 'disabled', 'aria-hidden', 'inert', 'aria-modal'],
            })
        }

        const menuTap: MenuTapState = { clean: false }
        const rtHold: RtHoldState = { openedWheel: false }
        let wasWheelModal = false
        let searchHold: SearchHoldState | undefined
        let gridWaitUntil = 0

        function openSearch(searchBox: HTMLInputElement) {
            focusElement(searchBox, true)
            searchBox.select?.()
            searchBox.dispatchEvent(new CustomEvent('xenonstream:gamepad-search-focus', { bubbles: true }))
        }

        // The list may not be there yet (a search without results): the focus waits for it instead of going elsewhere.
        function clearSearch(searchBox: HTMLInputElement) {
            clearSearchInput(searchBox)
            gridWaitUntil = performance.now() + GRID_RETURN_WAIT_MS
            returnToGrid()
        }

        function returnToGrid() {
            if (gridWaitUntil === 0) return
            const tile = findFocusableElements(document).find((el) => el.hasAttribute('data-gamepad-tile'))
            if (tile) {
                gridWaitUntil = 0
                focusElement(tile)
            } else if (performance.now() > gridWaitUntil) {
                gridWaitUntil = 0
            }
        }

        function poll() {
            if (document.hidden || !document.hasFocus()) {
                previous = undefined
                menuTap.downAt = undefined
                rtHold.downAt = undefined
                rtHold.openedWheel = false
                searchHold = undefined
                return
            }

            let input: NavigationInput | undefined
            let scroll: { dx: number, dy: number } | undefined
            let menuPad: Gamepad | undefined
            let rtHeld = false
            const pads = navigator.getGamepads()
            for (let i = 0; i < pads.length; i++) {
                const gamepad = pads[i]
                if (!gamepad?.connected || (gamepad.mapping !== 'standard' && gamepad.buttons.length < 16)) continue
                // Prefer the pad whose ☰ is down, so a second idle pad cannot cut a tap short.
                if (!menuPad || (gamepad.buttons[9]?.pressed && !menuPad.buttons[9]?.pressed)) menuPad = gamepad
                const rt = gamepad.buttons[7]
                if (rt?.pressed || (rt?.value ?? 0) >= TRIGGER_THRESHOLD) rtHeld = true
                scroll = scroll ?? readScrollStick(gamepad)
                input = input ?? readNavigationInput(gamepad, menuShortcutPreset)
            }

            const now = performance.now()
            const activeModal = getActiveModalScope(document)
            const isWheelModal = Boolean(activeModal?.hasAttribute(GAMEPAD_LETTER_WHEEL_MODAL_ATTR))
            const wheelAvailable = Boolean(document.querySelector(GAMEPAD_LETTER_WHEEL_HOST_SELECTOR)) && (!activeModal || isWheelModal)
            const rtAction = readRtHold(rtHold, rtHeld, now, wheelAvailable)
            if (rtAction === 'open_wheel') {
                userInteractedSinceRoute = true
                window.dispatchEvent(new CustomEvent(GAMEPAD_LETTER_WHEEL_OPEN_EVENT))
            } else if (rtAction === 'wheel_release') {
                window.dispatchEvent(new CustomEvent(GAMEPAD_LETTER_WHEEL_RELEASE_EVENT))
            } else if (rtAction === 'tap' && !activeModal) {
                userInteractedSinceRoute = true
                window.dispatchEvent(new CustomEvent(GAMEPAD_FILTER_EVENT, { detail: { step: 1 } }))
            }

            if (isWheelModal) {
                wasWheelModal = true
                previous = undefined
                return
            }
            if (wasWheelModal) {
                wasWheelModal = false
                // Ignore B / A still held from closing or confirming the radial wheel until released.
                waitForRelease = true
                previous = undefined
                return
            }

            if (scroll) {
                // The text of a dialog is not where the focus is: it scrolls from any of its buttons
                const container = activeModal?.querySelector('[data-gamepad-scroll]') ?? findScrollContainer(document.activeElement)
                container?.scrollBy({ left: scroll.dx, top: scroll.dy, behavior: 'auto' })
            }

            if (readMenuTap(menuTap, menuPad, now) && !activeModal) {
                userInteractedSinceRoute = true
                const target = document.activeElement instanceof HTMLElement ? document.activeElement : document.body
                target.dispatchEvent(new CustomEvent(GAMEPAD_OPTIONS_EVENT, { bubbles: true }))
            }

            if (wheelAvailable && input === 'filter_next') {
                input = undefined
            }

            if (waitForRelease) {
                if (ignoresCarriedInput(input, ignoreHeldInput)) return
                waitForRelease = false
            }

            const firstPress = input !== previous
            previous = input

            if (searchHold) {
                const searchBox = getActiveModalScope(document) ? null : document.querySelector<HTMLInputElement>(GAMEPAD_SEARCH_SELECTOR)
                const action = readSearchHold(searchHold, input === 'details', now)
                if (action !== 'wait' && action !== 'hold') searchHold = undefined
                if (searchBox && action === 'hold') clearSearch(searchBox)
                else if (searchBox && action === 'tap' && !input) openSearch(searchBox)
                if (input === 'details') return
            }

            if (!input) {
                returnToGrid()
                return
            }
            if (firstPress) gridWaitUntil = 0
            userInteractedSinceRoute = true

            const singleShot = isSingleShot(input)
            if (!firstPress && (singleShot || now < nextRepeat)) {
                return
            }
            nextRepeat = now + (firstPress ? 340 : 115)

            const modalScope = getActiveModalScope(document)
            const items = findFocusableElements(modalScope ?? document)
            const current = items.find((element) => element === document.activeElement)

            if (input === 'back') {
                if (current && current.matches(GAMEPAD_SEARCH_SELECTOR)) {
                    clearSearch(current as HTMLInputElement)
                    return
                }
                if (current && isTextEntryElement(current)) {
                    const wasGuarded = current.hasAttribute(NAV_GUARDED_ATTR)
                    releaseGamepadNavInputGuard(current)
                    if (!wasGuarded) {
                        current.blur()
                        const fallback = items.find((el) => el !== current)
                        if (fallback) focusElement(fallback)
                        return
                    }
                }
                if (modalScope) {
                    const cancelBtn = modalScope.querySelector<HTMLElement>('[data-gamepad-cancel]')
                    if (cancelBtn && !cancelBtn.matches(':disabled')) {
                        cancelBtn.click()
                        return
                    }
                    window.dispatchEvent(new CustomEvent('xenonstream:gamepad-back'))
                    return
                }
                onBack?.()
                return
            }

            if (input === 'filter_prev' || input === 'filter_next') {
                if (!modalScope) {
                    window.dispatchEvent(new CustomEvent(GAMEPAD_FILTER_EVENT, { detail: { step: input === 'filter_prev' ? -1 : 1 } }))
                }
                return
            }

            if (input === 'details') {
                const searchBox = modalScope ? null : document.querySelector<HTMLInputElement>(GAMEPAD_SEARCH_SELECTOR)
                if (searchBox && !searchBox.matches(':disabled')) {
                    // With a text in it, holding Y clears it: wait to see which of the two this press is.
                    if (searchBox.value !== '') searchHold = { since: now, done: false }
                    else openSearch(searchBox)
                    return
                }
                const card = current?.closest('.component_gametitle')
                const infoLink = card?.querySelector<HTMLElement>('.component_gametitle_infopage a')
                if (infoLink) {
                    infoLink.click()
                }
                return
            }

            if (input === 'page_prev' || input === 'page_next') {
                if (current && current.tagName === 'SELECT') {
                    cycleSelectElement(current as HTMLSelectElement, input === 'page_prev' ? -1 : 1)
                    return
                }
                const selector = input === 'page_prev' ? '[data-gamepad-page-prev]' : '[data-gamepad-page-next]'
                const scopeRoot: ParentNode = modalScope ?? document
                const pageBtn = scopeRoot.querySelector<HTMLElement>(selector)
                if (pageBtn && !pageBtn.matches(':disabled, [aria-disabled="true"]')) {
                    userInteractedSinceRoute = false
                    pageBtn.click()
                }
                return
            }

            if (!current) {
                const target = pickInitialFocusTarget(items, modalScope, document)
                if (target) focusElement(target)
                return
            }

            if (input === 'activate') {
                if (current.tagName === 'SELECT') {
                    cycleSelectElement(current as HTMLSelectElement, 1)
                    return
                }
                if (isTextEntryElement(current)) {
                    releaseGamepadNavInputGuard(current)
                    current.focus()
                    ;(current as HTMLInputElement).select?.()
                    // The on-screen keyboard host decides (per setting) which keyboard to show, if any.
                    window.dispatchEvent(new CustomEvent('xenonstream:open-osk', { detail: { input: current } }))
                    return
                }
                current.click()
                return
            }

            if (
                (input === 'left' || input === 'right') &&
                current.tagName === 'INPUT' &&
                (current as HTMLInputElement).type === 'range'
            ) {
                adjustRangeInput(current as HTMLInputElement, input === 'left' ? -1 : 1)
                return
            }

            const next = closestInDirection(current, items, input)
            if (next) {
                focusElement(next)
            }
        }

        function onWheelCommit() {
            focusBeforeModal = null
            if (pendingRaf) {
                window.cancelAnimationFrame(pendingRaf)
                pendingRaf = 0
            }
            clearMarker()
        }

        function onFocusRequest(event: Event) {
            const target = (event as CustomEvent<{ element?: HTMLElement }>).detail?.element
            if (target && target.isConnected && findFocusableElements(document).indexOf(target) !== -1) {
                focusElement(target)
            }
        }

        const timer = window.setInterval(poll, 32)
        window.addEventListener(GAMEPAD_FOCUS_REQUEST_EVENT, onFocusRequest)
        window.addEventListener(GAMEPAD_LETTER_WHEEL_COMMIT_EVENT, onWheelCommit)
        window.addEventListener('pointerdown', markUserInteraction, true)
        window.addEventListener('keydown', markUserInteraction, true)
        return () => {
            if (pendingRaf) {
                window.cancelAnimationFrame(pendingRaf)
            }
            if (pendingMutationCheck) {
                window.cancelAnimationFrame(pendingMutationCheck)
            }
            if (retryTimer) {
                window.clearTimeout(retryTimer)
            }
            observer?.disconnect()
            window.clearInterval(timer)
            window.removeEventListener(GAMEPAD_FOCUS_REQUEST_EVENT, onFocusRequest)
            window.removeEventListener(GAMEPAD_LETTER_WHEEL_COMMIT_EVENT, onWheelCommit)
            window.removeEventListener('pointerdown', markUserInteraction, true)
            window.removeEventListener('keydown', markUserInteraction, true)
            clearMarker()
        }
    }, [enabled, routeKey, onBack, menuShortcutPreset, suppressAutoFocus, ignoreHeldInput])
}
