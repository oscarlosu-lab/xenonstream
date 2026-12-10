import fs from 'node:fs'
import path from 'node:path'

import {
    clampCursor,
    createOskState,
    deleteBackward,
    focusedKey,
    getOskLayout,
    insertText,
    isOskInputType,
    keyAtColumn,
    keyCharacter,
    mapFocusToLayout,
    moveCursor,
    moveOskFocus,
    normalizeOskMode,
    OSK_COLUMNS,
    OSK_DELETE_REPEAT_DELAY_MS,
    OSK_DELETE_REPEAT_MS,
    OskCharKey,
    OskKey,
    OskPage,
    OskRepeater,
    pressOskKey,
    setOskPage,
    toggleOskCase,
} from '../../shared/oskLayout'
import { defaultSettings } from '../../renderer/context/userContext.defaults'

const PAGES: OskPage[] = ['letters', 'symbols', 'accents']

function label(key: OskKey): string {
    return key.kind === 'char' ? key.value : `[${key.action}${key.page ? ':' + key.page : ''}]`
}

function charKey(value: string): OskCharKey {
    return { kind: 'char', value, span: 1 }
}

describe('osk layout', () => {
    it.each(PAGES)('every row of the %s page fills the grid width', (page) => {
        const layout = getOskLayout(page)
        expect(layout.length).toBe(5)
        for (const row of layout) {
            expect(row.reduce((sum, key) => sum + key.span, 0)).toBe(OSK_COLUMNS)
        }
    })

    it.each(PAGES)('the %s page has backspace, space, done and a way to every other page', (page) => {
        const keys = getOskLayout(page).flat()
        const actions = keys.filter((key) => key.kind === 'action').map(label)
        expect(actions).toEqual(expect.arrayContaining(['[backspace]', '[space]', '[done]', '[cursor_left]', '[cursor_right]']))
        for (const other of PAGES.filter((p) => p !== page)) {
            expect(actions).toContain(`[page:${other}]`)
        }
    })

    it('letters are QWERTY', () => {
        const rows = getOskLayout('letters').map((row) => row.filter((key) => key.kind === 'char').map(label).join(''))
        expect(rows[1].startsWith('qwertyuiop')).toBe(true)
        expect(rows[2].startsWith('asdfghjkl')).toBe(true)
        expect(rows[3].startsWith('zxcvbnm')).toBe(true)
    })

    it('every char key is a single character', () => {
        for (const page of PAGES) {
            for (const key of getOskLayout(page).flat()) {
                if (key.kind === 'char') {
                    expect(Array.from(key.value)).toHaveLength(1)
                }
            }
        }
    })
})

describe('osk navigation', () => {
    const layout = getOskLayout('letters')

    it('wraps left and right inside a row', () => {
        expect(moveOskFocus(layout, { row: 1, key: 0 }, 'left')).toEqual({ row: 1, key: 10 })
        expect(moveOskFocus(layout, { row: 1, key: 10 }, 'right')).toEqual({ row: 1, key: 0 })
        expect(moveOskFocus(layout, { row: 1, key: 3 }, 'right')).toEqual({ row: 1, key: 4 })
    })

    it('wraps up and down across rows keeping the column', () => {
        expect(moveOskFocus(layout, { row: 0, key: 4 }, 'up')).toEqual({ row: 4, key: 2 })
        expect(moveOskFocus(layout, { row: 4, key: 2 }, 'down')).toEqual({ row: 0, key: 6 })
        expect(moveOskFocus(layout, { row: 1, key: 4 }, 'down')).toEqual({ row: 2, key: 4 })
    })

    it('lands on the wide key covering the column', () => {
        // 't' sits on column 4 → the 4-wide space key (columns 4-7) in the bottom row
        expect(label(layout[4][moveOskFocus(layout, { row: 3, key: 4 }, 'down').key])).toBe('[space]')
        // From the space key going up returns to the centre of its span (column 6 → 'n')
        const up = moveOskFocus(layout, { row: 4, key: 2 }, 'up')
        expect(label(layout[up.row][up.key])).toBe('n')
    })

    it('keyAtColumn falls back to the nearest key', () => {
        expect(keyAtColumn(layout[1], 99)).toBe(10)
        expect(keyAtColumn(layout[1], 0)).toBe(0)
    })

    it('clamps out-of-range focus before moving', () => {
        expect(moveOskFocus(layout, { row: 42, key: 42 }, 'left')).toEqual({ row: 4, key: 4 })
    })

    it('keeps the highlight in place when switching pages', () => {
        expect(mapFocusToLayout(layout, { row: 4, key: 0 }, getOskLayout('symbols'))).toEqual({ row: 4, key: 0 })
        const state = setOskPage({ ...createOskState(), focus: { row: 2, key: 3 } }, 'accents')
        expect(state.page).toBe('accents')
        expect(state.focus).toEqual({ row: 2, key: 3 })
        expect(setOskPage(state, 'accents')).toBe(state)
    })
})

describe('osk text editing', () => {
    it('inserts at the cursor and honours maxLength', () => {
        expect(insertText({ text: 'hlo', cursor: 1 }, 'el')).toEqual({ text: 'hello', cursor: 3 })
        expect(insertText({ text: 'abc', cursor: 3 }, 'de', 4)).toEqual({ text: 'abcd', cursor: 4 })
        expect(insertText({ text: 'abcd', cursor: 2 }, 'x', 4)).toEqual({ text: 'abcd', cursor: 2 })
        expect(insertText({ text: '', cursor: 0 }, 'x', -1)).toEqual({ text: 'x', cursor: 1 })
    })

    it('deletes backward and stops at the start', () => {
        expect(deleteBackward({ text: 'abc', cursor: 3 })).toEqual({ text: 'ab', cursor: 2 })
        expect(deleteBackward({ text: 'abc', cursor: 1 })).toEqual({ text: 'bc', cursor: 0 })
        expect(deleteBackward({ text: 'abc', cursor: 0 })).toEqual({ text: 'abc', cursor: 0 })
        expect(deleteBackward({ text: 'a😀', cursor: 3 })).toEqual({ text: 'a', cursor: 1 })
    })

    it('moves the cursor inside the bounds', () => {
        expect(moveCursor({ text: 'abc', cursor: 1 }, -5)).toEqual({ text: 'abc', cursor: 0 })
        expect(moveCursor({ text: 'abc', cursor: 1 }, 1)).toEqual({ text: 'abc', cursor: 2 })
        expect(moveCursor({ text: 'abc', cursor: 3 }, 1)).toEqual({ text: 'abc', cursor: 3 })
        expect(moveCursor({ text: '😀b', cursor: 0 }, 1)).toEqual({ text: '😀b', cursor: 2 })
        expect(moveCursor({ text: '😀b', cursor: 2 }, -1)).toEqual({ text: '😀b', cursor: 0 })
    })

    it('clamps an invalid cursor', () => {
        expect(clampCursor({ text: 'ab', cursor: 9 })).toEqual({ text: 'ab', cursor: 2 })
        expect(clampCursor({ text: 'ab', cursor: Number.NaN })).toEqual({ text: 'ab', cursor: 2 })
        expect(createOskState('hello').cursor).toBe(5)
    })
})

describe('osk key presses', () => {
    it('types lower and upper case, keeping ß as is', () => {
        expect(keyCharacter(charKey('a'), true)).toBe('A')
        expect(keyCharacter(charKey('é'), true)).toBe('É')
        expect(keyCharacter(charKey('ß'), true)).toBe('ß')
        expect(keyCharacter(charKey('1'), true)).toBe('1')
        let state = createOskState()
        state = pressOskKey(state, charKey('h')).state
        state = toggleOskCase(state)
        state = pressOskKey(state, charKey('i')).state
        expect(state.text).toBe('hI')
    })

    it('runs the action keys', () => {
        let state = createOskState('ab')
        state = pressOskKey(state, { kind: 'action', action: 'cursor_left', span: 1 }).state
        expect(state.cursor).toBe(1)
        state = pressOskKey(state, { kind: 'action', action: 'space', span: 4 }).state
        expect(state).toMatchObject({ text: 'a b', cursor: 2 })
        state = pressOskKey(state, { kind: 'action', action: 'backspace', span: 1 }).state
        expect(state).toMatchObject({ text: 'ab', cursor: 1 })
        state = pressOskKey(state, { kind: 'action', action: 'cursor_right', span: 1 }).state
        expect(state.cursor).toBe(2)
        state = pressOskKey(state, { kind: 'action', action: 'shift', span: 1 }).state
        expect(state.upper).toBe(true)
        state = pressOskKey(state, { kind: 'action', action: 'page', span: 2, page: 'symbols' }).state
        expect(state.page).toBe('symbols')
        const done = pressOskKey(state, { kind: 'action', action: 'done', span: 1 })
        expect(done.done).toBe(true)
        expect(done.state).toBe(state)
    })

    it('presses the focused key', () => {
        const state = createOskState()
        expect(label(focusedKey(state))).toBe('q')
        expect(pressOskKey(state, focusedKey(state), 0).state.text).toBe('')
    })
})

describe('osk repeater', () => {
    it('fires on press, after the delay and then at the repeat rate', () => {
        const rep = new OskRepeater(OSK_DELETE_REPEAT_DELAY_MS, OSK_DELETE_REPEAT_MS)
        expect(rep.update(true, 0)).toBe(true)
        expect(rep.update(true, 100)).toBe(false)
        expect(rep.update(true, 349)).toBe(false)
        expect(rep.update(true, 350)).toBe(true)
        expect(rep.update(true, 400)).toBe(false)
        expect(rep.update(true, 430)).toBe(true)
        expect(rep.update(false, 440)).toBe(false)
        expect(rep.update(true, 450)).toBe(true)
    })

    it('ignores a button held when tracking starts until it is released', () => {
        const rep = new OskRepeater(350, 80, true)
        expect(rep.update(true, 0)).toBe(false)
        expect(rep.update(true, 1000)).toBe(false)
        expect(rep.update(false, 1010)).toBe(false)
        expect(rep.update(true, 1020)).toBe(true)
    })

    it('never repeats single-shot buttons', () => {
        const rep = new OskRepeater(350, 0)
        expect(rep.update(true, 0)).toBe(true)
        expect(rep.update(true, 5000)).toBe(false)
    })
})

describe('osk setting', () => {
    it('defaults to auto (Steam keyboard in Steam sessions, ours elsewhere)', () => {
        expect(defaultSettings.ui_onscreen_keyboard).toBe('auto')
        expect(normalizeOskMode(undefined)).toBe('auto')
        expect(normalizeOskMode('bogus')).toBe('auto')
        expect(normalizeOskMode('steam')).toBe('steam')
        expect(normalizeOskMode('off')).toBe('off')
    })

    it('only opens for text and search inputs', () => {
        expect(isOskInputType('text')).toBe(true)
        expect(isOskInputType('search')).toBe(true)
        expect(isOskInputType('')).toBe(true)
        expect(isOskInputType('password')).toBe(false)
        expect(isOskInputType('range')).toBe(false)
    })

    it('ships every osk string in all locales', () => {
        const dir = path.join(__dirname, '../../renderer/languages')
        const read = (file: string) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')).translation
        const en = read('en-US.json')
        const oskKeys = Object.keys(en.osk)
        const settingKeys = Object.keys(en.settings.input).filter((key) => key.startsWith('osk'))
        expect(oskKeys.length).toBeGreaterThan(5)
        expect(settingKeys.length).toBeGreaterThan(3)
        const files = fs.readdirSync(dir).filter((file) => file.endsWith('.json'))
        expect(files).toHaveLength(16)
        for (const file of files) {
            const locale = read(file)
            for (const key of oskKeys) {
                expect([file, key, typeof locale.osk?.[key]]).toEqual([file, key, 'string'])
            }
            for (const key of settingKeys) {
                expect([file, key, typeof locale.settings?.input?.[key]]).toEqual([file, key, 'string'])
            }
        }
    })
})
