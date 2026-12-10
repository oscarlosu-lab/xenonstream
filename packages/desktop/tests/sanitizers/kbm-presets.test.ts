import {
    BUILTIN_PRESETS,
    copyPreset,
    DEFAULT_PRESET_ID,
    exportPreset,
    genreFromCategories,
    GENRE_IDS,
    getBuiltinPreset,
    importPreset,
    KbmPreset,
    migrateLegacySettings,
    presetToPadConfig,
    rememberPresetChoice,
    sanitizePreset,
    sanitizeTitlePresets,
    sanitizeUserPresets,
    selectPreset,
    streamFromServerId,
    streamUsesNativeMouseKeyboard,
} from '../../shared/kbmPresets'
import { codeLabel, legacyKeyToCode, migrateLegacyKeymap } from '../../shared/keyCodes'
import { defaultSettings } from '../../renderer/context/userContext.defaults'

describe('Key-code migration from the old e.key map', () => {
    test('maps known keys to physical codes', () => {
        expect(legacyKeyToCode('a')).toBe('KeyA')
        expect(legacyKeyToCode('A')).toBe('KeyA')
        expect(legacyKeyToCode('[')).toBe('BracketLeft')
        expect(legacyKeyToCode('=')).toBe('Equal')
        expect(legacyKeyToCode(' ')).toBe('Space')
        expect(legacyKeyToCode('ArrowUp')).toBe('ArrowUp')
        expect(legacyKeyToCode('7')).toBe('Digit7')
        expect(legacyKeyToCode('Shift')).toBe('ShiftLeft')
        expect(legacyKeyToCode('F5')).toBe('F5')
        expect(legacyKeyToCode('é')).toBeUndefined()
    })

    test('keeps every user binding it can place, merging keys that share a position', () => {
        const { bindings, unmapped } = migrateLegacyKeymap({ a: 'A', Enter: 'A', w: 'LeftStickUp', '-': 'LeftTrigger', 'é': 'B', q: 'NotAControl' })
        expect(bindings).toEqual({ KeyA: ['A'], Enter: ['A'], KeyW: ['LeftStickUp'], Minus: ['LeftTrigger'] })
        expect(unmapped).toEqual(['é'])
    })

    test('customized map becomes the default user preset; untouched map needs nothing', () => {
        const shipped = defaultSettings.input_mousekeyboard_config
        const untouched = migrateLegacySettings({ ...shipped }, shipped, [], undefined, 'My keys', 'user:abc')
        expect(untouched.migratedPreset).toBeUndefined()
        expect(untouched.defaultPresetId).toBe(DEFAULT_PRESET_ID)

        const custom = { ...shipped, w: 'LeftStickUp', s: 'LeftStickDown' }
        const result = migrateLegacySettings(custom, shipped, [], undefined, 'My keys', 'user:abc')
        expect(result.migratedPreset?.id).toBe('user:abc')
        expect(result.defaultPresetId).toBe('user:abc')
        expect(result.migratedPreset?.bindings.KeyW).toEqual(['LeftStickUp'])
        expect(result.migratedPreset?.bindings.KeyA).toEqual(['A'])
        expect(result.migratedPreset?.bindings.Enter).toEqual(['A'])
        expect(result.userPresets).toHaveLength(1)
    })

    test('label uses the user layout when known (AZERTY: KeyQ shows A)', () => {
        const azerty = new Map([['KeyQ', 'a'], ['KeyW', 'z']])
        expect(codeLabel('KeyQ', azerty)).toBe('A')
        expect(codeLabel('KeyQ')).toBe('Q')
        expect(codeLabel('ShiftLeft', azerty)).toBe('Shift L')
        expect(codeLabel('Space', azerty)).toBe('Space')
    })
})

describe('Built-in presets', () => {
    test('one per genre, read-only, valid bindings, default is Action/adventure', () => {
        expect(BUILTIN_PRESETS.map((p) => p.genre)).toEqual(GENRE_IDS)
        for (const preset of BUILTIN_PRESETS) {
            expect(preset.builtIn).toBe(true)
            expect(Object.keys(preset.bindings).length).toBeGreaterThan(8)
            expect(sanitizePreset({ ...preset, id: 'user:x' })?.bindings).toEqual(preset.bindings)
        }
        expect(getBuiltinPreset(DEFAULT_PRESET_ID)?.genre).toBe('action')
    })

    test('keys-only genres leave the mouse free; racing steers with ramped stick and instant throttle', () => {
        for (const genre of ['fighting', 'sports', 'platformer', 'puzzle']) {
            expect(getBuiltinPreset('builtin:' + genre)?.mouseMode).toBe('off')
        }
        const racing = getBuiltinPreset('builtin:racing') as KbmPreset
        expect(racing.mouseMode).toBe('steering')
        expect(racing.stickRampMs).toBe(150)
        expect(racing.triggerRampMs).toBe(0)
        expect(racing.bindings.KeyC).toEqual(['SteerCenter'])
        expect(getBuiltinPreset('builtin:shooter')?.bindings.CapsLock).toEqual(['Precision'])
    })

    test('preset to pad config: the global mouse switch overrides the preset mode', () => {
        const shooter = getBuiltinPreset('builtin:shooter') as KbmPreset
        expect(presetToPadConfig(shooter, { enabled: false, sensitivity: 50, invertY: false }).mouseMode).toBe('off')
        const on = presetToPadConfig(shooter, { enabled: true, sensitivity: 70, invertY: true })
        expect(on.mouseMode).toBe('camera')
        expect(on.mouse.sensitivity).toBe(70)
        expect(on.mouse.invertY).toBe(true)
    })
})

describe('Preset sanitize, copy, export/import', () => {
    test('unknown fields dropped, values clamped, never built-in', () => {
        const preset = sanitizePreset({
            id: 'builtin:shooter',
            name: '  Mine\u0000  ',
            builtIn: true,
            evil: '<script>',
            bindings: { KeyA: ['A', 'Nope'], 'x y': ['B'] },
            mouseMode: 'laser',
            curve: 99,
            push: -1,
            smoothingMs: 1000,
            yRatio: 0.01,
            stickRampMs: 9999,
            precisionPercent: 5,
            comboDelayMs: 'x',
        }) as KbmPreset
        expect(preset.builtIn).toBe(false)
        expect(preset.id.startsWith('user:')).toBe(true)
        expect(preset.name).toBe('Mine')
        expect((preset as any).evil).toBeUndefined()
        expect(preset.bindings).toEqual({ KeyA: ['A'] })
        expect(preset.mouseMode).toBe('off')
        expect(preset.curve).toBe(3)
        expect(preset.push).toBe(0)
        expect(preset.smoothingMs).toBe(60)
        expect(preset.yRatio).toBe(0.5)
        expect(preset.stickRampMs).toBe(300)
        expect(preset.precisionPercent).toBe(20)
        expect(preset.comboDelayMs).toBe(80)
        expect(sanitizePreset(null)).toBeUndefined()
        expect(sanitizePreset([])).toBeUndefined()
    })

    test('user preset list: de-duplicated and bounded', () => {
        const list = sanitizeUserPresets([{ id: 'user:a', name: 'A' }, { id: 'user:a', name: 'B' }, 'junk', null])
        expect(list.map((p) => p.name)).toEqual(['A'])
        expect(sanitizeUserPresets('nope')).toEqual([])
    })

    test('copy of a built-in is editable; export/import round trip', () => {
        const copy = copyPreset(getBuiltinPreset('builtin:racing') as KbmPreset, 'My racing', 'user:r1')
        expect(copy.builtIn).toBe(false)
        expect(copy.genre).toBe('racing')
        const text = exportPreset(copy)
        expect(text).not.toContain('user:r1')
        const back = importPreset(text, 'user:r2') as KbmPreset
        expect(back.id).toBe('user:r2')
        expect(back.bindings).toEqual(copy.bindings)
        expect(back.stickRampMs).toBe(150)
        expect(importPreset('not json')).toBeUndefined()
        expect(importPreset('{"format":"xenonstream-kbm-preset","preset":{"bindings":{}}}')).toBeUndefined()
    })
})

describe('Auto-selection', () => {
    test('first category that maps to a genre', () => {
        expect(genreFromCategories(['Shooter', 'Action & adventure'])).toBe('shooter')
        expect(genreFromCategories(['Classics', 'Racing & flying'])).toBe('racing')
        expect(genreFromCategories(['Role playing'])).toBe('rpg')
        expect(genreFromCategories(['Tools', 'Other'])).toBeUndefined()
        expect(genreFromCategories(undefined)).toBeUndefined()
    })

    test('Fighting only when neither Action & adventure nor Role playing comes before it', () => {
        expect(genreFromCategories(['Fighting'])).toBe('fighting')
        expect(genreFromCategories(['Fighting', 'Action & adventure'])).toBe('fighting')
        expect(genreFromCategories(['Action & adventure', 'Fighting'])).toBe('action')
        expect(genreFromCategories(['Role playing', 'Fighting'])).toBe('rpg')
        expect(genreFromCategories(['Classics', 'Fighting', 'Shooter'])).toBe('fighting')
    })

    test('per-title choice wins; unknown categories fall back to the default; toggle off skips genres', () => {
        const user = sanitizePreset({ id: 'user:mine', name: 'Mine', bindings: { KeyA: ['A'] } }) as KbmPreset
        const settings = { userPresets: [user], defaultPresetId: 'builtin:rpg', titlePresets: { T1: 'user:mine' }, autoSelect: true }
        expect(selectPreset({ type: 'cloud', titleId: 'T1', categories: ['Shooter'] }, settings)).toMatchObject({ source: 'title', preset: { id: 'user:mine' } })
        expect(selectPreset({ type: 'cloud', titleId: 'T2', categories: ['Shooter'] }, settings)).toMatchObject({ source: 'genre', preset: { id: 'builtin:shooter' } })
        expect(selectPreset({ type: 'cloud', titleId: 'T2', categories: [] }, settings)).toMatchObject({ source: 'default', preset: { id: 'builtin:rpg' } })
        expect(selectPreset({ type: 'cloud', titleId: 'T2', categories: ['Shooter'] }, { ...settings, autoSelect: false }).preset.id).toBe('builtin:rpg')
        // A remembered preset that was deleted falls back
        expect(selectPreset({ type: 'cloud', titleId: 'T1', categories: [] }, { ...settings, userPresets: [] }).preset.id).toBe('builtin:rpg')
        expect(selectPreset({ type: 'cloud', titleId: 'T3' }, { userPresets: [] }).preset.id).toBe(DEFAULT_PRESET_ID)
    })

    test('Remote Play uses its remembered choice, never a genre guess', () => {
        const settings = { userPresets: [], defaultPresetId: 'builtin:action', remotePresetId: 'builtin:racing' }
        expect(selectPreset({ type: 'home', categories: ['Shooter'] }, settings)).toMatchObject({ source: 'remote', preset: { id: 'builtin:racing' } })
        expect(selectPreset({ type: 'home', categories: ['Shooter'] }, { ...settings, remotePresetId: '' })).toMatchObject({ source: 'default', preset: { id: 'builtin:action' } })
        const remembered = rememberPresetChoice({ type: 'home' }, 'builtin:sports', { T1: 'x' })
        expect(remembered.remotePresetId).toBe('builtin:sports')
        expect(rememberPresetChoice({ type: 'cloud', titleId: 'T9' }, 'builtin:sports', {}).titlePresets).toEqual({ T9: 'builtin:sports' })
    })

    test('title preset map sanitize', () => {
        expect(sanitizeTitlePresets({ ok_1: 'builtin:action', 'bad id!': 'x', n: 5 })).toEqual({ ok_1: 'builtin:action' })
    })
})

describe('Games with native mouse and keyboard', () => {
    test('stream route gives the stream kind and title', () => {
        expect(streamFromServerId('xcloud_FORZA5')).toEqual({ type: 'cloud', titleId: 'FORZA5' })
        expect(streamFromServerId('F4000ABCDEF')).toEqual({ type: 'home' })
        expect(streamFromServerId(undefined)).toEqual({ type: 'home' })
    })

    test('per-title choice switches a cloud game to native; the global setting always wins; Remote Play has no choice', () => {
        const titles = { T1: 'native', T2: 'virtual', T3: 'junk' }
        expect(streamUsesNativeMouseKeyboard(false, titles, { type: 'cloud', titleId: 'T1' })).toBe(true)
        expect(streamUsesNativeMouseKeyboard(false, titles, { type: 'cloud', titleId: 'T2' })).toBe(false)
        expect(streamUsesNativeMouseKeyboard(false, titles, { type: 'cloud', titleId: 'T3' })).toBe(false)
        expect(streamUsesNativeMouseKeyboard(true, {}, { type: 'cloud', titleId: 'T2' })).toBe(true)
        expect(streamUsesNativeMouseKeyboard(false, titles, { type: 'home' })).toBe(false)
    })
})
