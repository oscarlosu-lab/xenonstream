// Keyboard & mouse presets for the Keyboard to Gamepad mode: bindings + mouse + feel settings.
// The built-in layouts below are written for XenonStream (genre starting points, not per-game tuning).

import {
    Bindings,
    clampComboDelayMs,
    clampCurve,
    clampPrecisionPercent,
    clampPush,
    clampRampMs,
    clampSmoothingMs,
    clampSteerReturnMs,
    clampYRatio,
    FeelConfig,
    MouseMode,
    MouseShape,
    normalizeMouseMode,
    PadControl,
    sanitizeBindings,
    VirtualPadConfig,
} from './virtualPad'
import { migrateLegacyKeymap, sameLegacyKeymap } from './keyCodes'

export type GenreId =
    | 'shooter' | 'action' | 'rpg' | 'racing' | 'sports' | 'fighting'
    | 'platformer' | 'strategy' | 'flight' | 'topdown' | 'puzzle'

export const GENRE_IDS: readonly GenreId[] = ['shooter', 'action', 'rpg', 'racing', 'sports', 'fighting', 'platformer', 'strategy', 'flight', 'topdown', 'puzzle']

export interface KbmPreset {
    id: string
    /** Display name of a user preset. Built-in presets are named by their genre (translated). */
    name: string
    builtIn: boolean
    genre?: GenreId
    bindings: Bindings
    mouseMode: MouseMode
    curve: number
    push: number
    smoothingMs: number
    yRatio: number
    steerReturnMs: number
    stickRampMs: number
    triggerRampMs: number
    precisionPercent: number
    comboDelayMs: number
}

export const BUILTIN_PREFIX = 'builtin:'
export const USER_PREFIX = 'user:'
export const DEFAULT_PRESET_ID = BUILTIN_PREFIX + 'action'
export const PRESET_EXPORT_FORMAT = 'xenonstream-kbm-preset'
export const MAX_USER_PRESETS = 50
export const MAX_PRESET_NAME = 40

type BindingSpec = Record<string, PadControl | PadControl[]>

function b(spec: BindingSpec): Bindings {
    const out: Bindings = {}
    for (const [code, value] of Object.entries(spec)) {
        out[code] = Array.isArray(value) ? value : [value]
    }
    return out
}

const MOVE_WASD: BindingSpec = {
    KeyW: 'LeftStickUp', KeyS: 'LeftStickDown', KeyA: 'LeftStickLeft', KeyD: 'LeftStickRight',
}
const DPAD_ARROWS: BindingSpec = {
    ArrowUp: 'DPadUp', ArrowDown: 'DPadDown', ArrowLeft: 'DPadLeft', ArrowRight: 'DPadRight',
}
const DPAD_DIGITS: BindingSpec = {
    Digit1: 'DPadUp', Digit2: 'DPadRight', Digit3: 'DPadDown', Digit4: 'DPadLeft',
}
const SYSTEM: BindingSpec = {
    Tab: 'View', Enter: 'Menu', Home: 'Nexus',
}
const MOUSE_DEFAULTS: BindingSpec = {
    Mouse0: 'RightTrigger', Mouse2: 'LeftTrigger', Mouse1: 'RightThumb', WheelUp: 'RightShoulder', WheelDown: 'LeftShoulder',
}

interface Tuning {
    mouseMode: MouseMode
    curve?: number
    push?: number
    smoothingMs?: number
    yRatio?: number
    steerReturnMs?: number
    stickRampMs?: number
    triggerRampMs?: number
    precisionPercent?: number
    comboDelayMs?: number
}

function builtIn(genre: GenreId, spec: BindingSpec, tuning: Tuning): KbmPreset {
    return {
        id: BUILTIN_PREFIX + genre,
        name: genre,
        builtIn: true,
        genre,
        bindings: b(spec),
        mouseMode: tuning.mouseMode,
        curve: tuning.curve ?? 1.3,
        push: tuning.push ?? 0.15,
        smoothingMs: tuning.smoothingMs ?? 8,
        yRatio: tuning.yRatio ?? 1,
        steerReturnMs: tuning.steerReturnMs ?? 0,
        stickRampMs: tuning.stickRampMs ?? 0,
        triggerRampMs: tuning.triggerRampMs ?? 0,
        precisionPercent: tuning.precisionPercent ?? 50,
        comboDelayMs: tuning.comboDelayMs ?? 80,
    }
}

export const BUILTIN_PRESETS: readonly KbmPreset[] = [
    builtIn('shooter', {
        ...MOVE_WASD, ...DPAD_ARROWS, ...DPAD_DIGITS, ...SYSTEM, ...MOUSE_DEFAULTS,
        Space: 'A', ControlLeft: 'B', KeyC: 'B', KeyR: 'X', KeyE: 'Y', KeyF: 'RightThumb', KeyV: 'RightThumb',
        ShiftLeft: 'LeftThumb', KeyQ: 'LeftShoulder', KeyG: 'RightShoulder', CapsLock: 'Precision',
    }, { mouseMode: 'camera', curve: 1.2, push: 0.18, smoothingMs: 6, yRatio: 0.9 }),

    builtIn('action', {
        ...MOVE_WASD, ...DPAD_ARROWS, ...DPAD_DIGITS, ...SYSTEM, ...MOUSE_DEFAULTS,
        Space: 'A', KeyC: 'B', ControlLeft: 'B', KeyE: 'X', KeyR: 'Y', ShiftLeft: 'LeftThumb',
        KeyQ: 'LeftShoulder', KeyF: 'RightShoulder', KeyV: 'RightThumb', CapsLock: 'Precision',
    }, { mouseMode: 'camera' }),

    builtIn('rpg', {
        ...MOVE_WASD, ...DPAD_ARROWS, ...DPAD_DIGITS, ...SYSTEM, ...MOUSE_DEFAULTS,
        Space: 'A', KeyC: 'B', KeyE: 'X', KeyR: 'Y', ShiftLeft: 'LeftThumb', KeyQ: 'LeftShoulder',
        KeyF: 'RightShoulder', KeyI: 'View', KeyM: 'View', KeyZ: ['LeftShoulder', 'A'], KeyX: ['LeftShoulder', 'X'],
        CapsLock: 'Precision',
    }, { mouseMode: 'camera', curve: 1.4, push: 0.15, smoothingMs: 12 }),

    builtIn('racing', {
        ...DPAD_ARROWS, ...SYSTEM,
        KeyW: 'RightTrigger', KeyS: 'LeftTrigger', KeyA: 'LeftStickLeft', KeyD: 'LeftStickRight',
        Space: 'A', KeyE: 'X', KeyR: 'Y', KeyQ: 'B', ShiftLeft: 'RightShoulder', ControlLeft: 'LeftShoulder',
        KeyV: 'RightThumb', KeyB: 'LeftThumb', KeyC: 'SteerCenter', CapsLock: 'Precision',
        Mouse0: 'RightTrigger', Mouse2: 'LeftTrigger', Mouse1: 'A',
    }, { mouseMode: 'steering', curve: 1.2, push: 0.05, stickRampMs: 150, triggerRampMs: 0 }),

    builtIn('sports', {
        ...MOVE_WASD, ...DPAD_DIGITS, ...SYSTEM,
        ArrowUp: 'RightStickUp', ArrowDown: 'RightStickDown', ArrowLeft: 'RightStickLeft', ArrowRight: 'RightStickRight',
        KeyJ: 'A', KeyK: 'B', KeyU: 'X', KeyI: 'Y', KeyQ: 'LeftShoulder', KeyE: 'RightShoulder',
        ShiftLeft: 'RightTrigger', ControlLeft: 'LeftTrigger', KeyL: 'RightThumb', KeyH: 'LeftThumb', CapsLock: 'Precision',
    }, { mouseMode: 'off' }),

    builtIn('fighting', {
        ...SYSTEM,
        KeyW: 'DPadUp', KeyS: 'DPadDown', KeyA: 'DPadLeft', KeyD: 'DPadRight', ...DPAD_ARROWS,
        KeyU: 'X', KeyI: 'Y', KeyO: 'RightShoulder', KeyP: 'LeftShoulder',
        KeyJ: 'A', KeyK: 'B', KeyL: 'RightTrigger', Semicolon: 'LeftTrigger',
    }, { mouseMode: 'off', comboDelayMs: 0 }),

    builtIn('platformer', {
        ...MOVE_WASD, ...DPAD_ARROWS, ...SYSTEM,
        Space: 'A', KeyJ: 'X', KeyK: 'B', KeyL: 'Y', ShiftLeft: 'RightTrigger', ControlLeft: 'LeftTrigger',
        KeyQ: 'LeftShoulder', KeyE: 'RightShoulder', CapsLock: 'Precision',
    }, { mouseMode: 'off' }),

    builtIn('strategy', {
        ...MOVE_WASD, ...DPAD_ARROWS, ...DPAD_DIGITS, ...SYSTEM,
        Mouse0: 'A', Mouse2: 'B', Mouse1: 'RightThumb', WheelUp: 'RightShoulder', WheelDown: 'LeftShoulder',
        Space: 'A', Backspace: 'B', KeyF: 'X', KeyR: 'Y', KeyQ: 'LeftShoulder', KeyE: 'RightShoulder',
        ShiftLeft: 'RightTrigger', ControlLeft: 'LeftTrigger', KeyV: 'LeftThumb', CapsLock: 'Precision',
    }, { mouseMode: 'camera', curve: 1, push: 0.1, smoothingMs: 20 }),

    builtIn('flight', {
        ...MOVE_WASD, ...DPAD_ARROWS, ...SYSTEM,
        ShiftLeft: 'RightTrigger', ControlLeft: 'LeftTrigger', KeyQ: 'LeftShoulder', KeyE: 'RightShoulder',
        Space: 'A', KeyC: 'B', KeyF: 'X', KeyR: 'Y', KeyV: 'RightThumb', KeyB: 'LeftThumb', CapsLock: 'Precision',
        Mouse0: 'A', Mouse2: 'X', Mouse1: 'RightThumb',
    }, { mouseMode: 'camera', curve: 1.5, push: 0.1, smoothingMs: 16, stickRampMs: 120, triggerRampMs: 120 }),

    builtIn('topdown', {
        ...MOVE_WASD, ...DPAD_ARROWS, ...DPAD_DIGITS, ...SYSTEM, ...MOUSE_DEFAULTS,
        Space: 'A', ShiftLeft: 'B', KeyR: 'X', KeyF: 'Y', KeyQ: 'LeftShoulder', KeyE: 'RightShoulder',
        CapsLock: 'Precision',
    }, { mouseMode: 'camera', curve: 1, push: 0.25, smoothingMs: 15 }),

    builtIn('puzzle', {
        ...MOVE_WASD, ...DPAD_ARROWS, ...SYSTEM,
        Space: 'A', KeyJ: 'A', Backspace: 'B', KeyK: 'B', KeyU: 'X', KeyI: 'Y', KeyQ: 'LeftShoulder', KeyE: 'RightShoulder',
        KeyZ: 'LeftTrigger', KeyX: 'RightTrigger',
    }, { mouseMode: 'off' }),
]

export function getBuiltinPreset(id: string): KbmPreset | undefined {
    return BUILTIN_PRESETS.find((preset) => preset.id === id)
}

export function isKeysOnlyPreset(preset: KbmPreset): boolean {
    return preset.mouseMode === 'off'
}

// ---------------------------------------------------------------------------------------------------------------
// Sanitize (user presets, import)

function sanitizeName(value: unknown, fallback: string): string {
    if (typeof value !== 'string') {
        return fallback
    }
    const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_PRESET_NAME)
    return cleaned === '' ? fallback : cleaned
}

function sanitizeUserId(value: unknown): string | undefined {
    if (typeof value === 'string' && /^user:[A-Za-z0-9_-]{1,40}$/.test(value)) {
        return value
    }
    return undefined
}

export function newUserPresetId(random: () => number = Math.random): string {
    return USER_PREFIX + Math.floor(random() * 0xffffffff).toString(36) + Date.now().toString(36)
}

/** A user preset from untrusted data: unknown fields dropped, values clamped, never built-in. */
export function sanitizePreset(raw: unknown, fallbackId?: string): KbmPreset | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return undefined
    }
    const src = raw as Record<string, unknown>
    const id = sanitizeUserId(src.id) ?? sanitizeUserId(fallbackId) ?? newUserPresetId()
    const genre = typeof src.genre === 'string' && (GENRE_IDS as readonly string[]).includes(src.genre) ? src.genre as GenreId : undefined
    return {
        id,
        name: sanitizeName(src.name, 'Preset'),
        builtIn: false,
        genre,
        bindings: sanitizeBindings(src.bindings),
        mouseMode: normalizeMouseMode(src.mouseMode),
        curve: clampCurve(src.curve),
        push: clampPush(src.push),
        smoothingMs: clampSmoothingMs(src.smoothingMs),
        yRatio: clampYRatio(src.yRatio),
        steerReturnMs: clampSteerReturnMs(src.steerReturnMs),
        stickRampMs: clampRampMs(src.stickRampMs),
        triggerRampMs: clampRampMs(src.triggerRampMs),
        precisionPercent: clampPrecisionPercent(src.precisionPercent),
        comboDelayMs: clampComboDelayMs(src.comboDelayMs),
    }
}

export function sanitizeUserPresets(raw: unknown): KbmPreset[] {
    if (!Array.isArray(raw)) {
        return []
    }
    const seen = new Set<string>()
    const result: KbmPreset[] = []
    for (const entry of raw.slice(0, MAX_USER_PRESETS)) {
        const preset = sanitizePreset(entry)
        if (preset && !seen.has(preset.id)) {
            seen.add(preset.id)
            result.push(preset)
        }
    }
    return result
}

export function copyPreset(source: KbmPreset, name: string, id = newUserPresetId()): KbmPreset {
    return sanitizePreset({ ...source, id, name, builtIn: false }) as KbmPreset
}

export function exportPreset(preset: KbmPreset): string {
    const { id: _id, builtIn: _builtIn, ...rest } = preset
    return JSON.stringify({ format: PRESET_EXPORT_FORMAT, version: 1, preset: rest }, null, 2)
}

/** Parse an exported preset (or a bare preset object). Returns undefined for anything unusable. */
export function importPreset(text: string, id = newUserPresetId()): KbmPreset | undefined {
    let parsed: unknown
    try {
        parsed = JSON.parse(text)
    } catch {
        return undefined
    }
    if (!parsed || typeof parsed !== 'object') {
        return undefined
    }
    const wrapper = parsed as Record<string, unknown>
    const body = wrapper.format === PRESET_EXPORT_FORMAT ? wrapper.preset : parsed
    if (!body || typeof body !== 'object') {
        return undefined
    }
    const preset = sanitizePreset({ ...(body as object), id }, id)
    if (!preset || Object.keys(preset.bindings).length === 0) {
        return undefined
    }
    return preset
}

// ---------------------------------------------------------------------------------------------------------------
// Lookup and selection

export function allPresets(userPresets: readonly KbmPreset[]): KbmPreset[] {
    return [...BUILTIN_PRESETS, ...userPresets]
}

export function findPreset(id: unknown, userPresets: readonly KbmPreset[]): KbmPreset | undefined {
    if (typeof id !== 'string') {
        return undefined
    }
    return getBuiltinPreset(id) ?? userPresets.find((preset) => preset.id === id)
}

const CATEGORY_GENRES: Record<string, GenreId> = {
    'shooter': 'shooter',
    'action-and-adventure': 'action',
    'role-playing': 'rpg',
    'racing-and-flying': 'racing',
    'sports': 'sports',
    'fighting': 'fighting',
    'platformer': 'platformer',
    'strategy': 'strategy',
    'simulation': 'strategy',
    'multi-player-online-battle-arena': 'topdown',
    'puzzle-and-trivia': 'puzzle',
    'card-and-board': 'puzzle',
    'word': 'puzzle',
    'casino': 'puzzle',
    'family-and-kids': 'platformer',
}

function slug(name: string): string {
    return String(name || '')
        .toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
}

/**
 * Genre for a title from its store categories (main category first): the first category that maps to a genre.
 * "Fighting" only counts when neither "Action & adventure" nor "Role playing" comes before it: the store also tags
 * combat-heavy action games as Fighting, and those keep mouse aim.
 */
export function genreFromCategories(categories: readonly unknown[] | undefined): GenreId | undefined {
    if (!Array.isArray(categories)) {
        return undefined
    }
    const before = new Set<GenreId>()
    for (const category of categories) {
        if (typeof category !== 'string') {
            continue
        }
        const genre = CATEGORY_GENRES[slug(category)]
        if (genre === undefined) {
            continue
        }
        if (genre === 'fighting' && (before.has('action') || before.has('rpg'))) {
            continue
        }
        return genre
    }
    return undefined
}

export interface PresetSelectionSettings {
    userPresets: readonly KbmPreset[]
    defaultPresetId?: string
    titlePresets?: Record<string, string>
    remotePresetId?: string
    autoSelect?: boolean
}

export type PresetSource = 'title' | 'genre' | 'remote' | 'default'

export interface PresetSelection {
    preset: KbmPreset
    source: PresetSource
}

export function defaultPreset(settings: PresetSelectionSettings): KbmPreset {
    return findPreset(settings.defaultPresetId, settings.userPresets) ?? getBuiltinPreset(DEFAULT_PRESET_ID) as KbmPreset
}

/**
 * Preset for a stream. xCloud: the user's choice for the title, else the genre (auto-selection), else the default.
 * Remote Play has no title: the remembered Remote Play choice, else the default. Never a genre guess.
 */
export function selectPreset(
    stream: { type: 'cloud' | 'home'; titleId?: string; categories?: readonly unknown[] },
    settings: PresetSelectionSettings,
): PresetSelection {
    if (stream.type === 'home') {
        const remote = findPreset(settings.remotePresetId, settings.userPresets)
        return remote ? { preset: remote, source: 'remote' } : { preset: defaultPreset(settings), source: 'default' }
    }
    const titleChoice = stream.titleId ? settings.titlePresets?.[stream.titleId] : undefined
    const chosen = findPreset(titleChoice, settings.userPresets)
    if (chosen) {
        return { preset: chosen, source: 'title' }
    }
    if (settings.autoSelect !== false) {
        const genre = genreFromCategories(stream.categories)
        const byGenre = genre ? getBuiltinPreset(BUILTIN_PREFIX + genre) : undefined
        if (byGenre) {
            return { preset: byGenre, source: 'genre' }
        }
    }
    return { preset: defaultPreset(settings), source: 'default' }
}

/** Remember the user's pick for this stream (per title on xCloud, one choice for Remote Play). */
export function rememberPresetChoice(
    stream: { type: 'cloud' | 'home'; titleId?: string },
    presetId: string,
    titlePresets: Record<string, string> | undefined,
): { titlePresets: Record<string, string>; remotePresetId?: string } {
    const next = { ...(titlePresets || {}) }
    if (stream.type === 'home') {
        return { titlePresets: next, remotePresetId: presetId }
    }
    if (stream.titleId && /^[A-Za-z0-9_-]{1,64}$/.test(stream.titleId)) {
        next[stream.titleId] = presetId
    }
    return { titlePresets: next }
}

export function sanitizeTitlePresets(raw: unknown): Record<string, string> {
    const result: Record<string, string> = {}
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return result
    }
    let count = 0
    for (const [titleId, presetId] of Object.entries(raw as Record<string, unknown>)) {
        if (count >= 2000) {
            break
        }
        if (/^[A-Za-z0-9_-]{1,64}$/.test(titleId) && typeof presetId === 'string' && presetId.length <= 64) {
            result[titleId] = presetId
            count++
        }
    }
    return result
}

// ---------------------------------------------------------------------------------------------------------------
// Games with native mouse and keyboard

export type NativeMouseKeyboardChoice = 'native' | 'virtual'

export interface StreamRef {
    type: 'cloud' | 'home'
    titleId?: string
}

/** The stream route is /stream/xcloud_<titleId> for a cloud game and /stream/<consoleId> for Remote Play. */
export function streamFromServerId(serverId: unknown): StreamRef {
    if (typeof serverId === 'string' && serverId.startsWith('xcloud')) {
        return { type: 'cloud', titleId: serverId.substring(7) }
    }
    return { type: 'home' }
}

export function sanitizeNativeTitles(raw: unknown): Record<string, NativeMouseKeyboardChoice> {
    const result: Record<string, NativeMouseKeyboardChoice> = {}
    for (const [titleId, choice] of Object.entries(sanitizeTitlePresets(raw))) {
        if (choice === 'native' || choice === 'virtual') {
            result[titleId] = choice
        }
    }
    return result
}

/**
 * Whether a stream uses the console's own mouse and keyboard support instead of Keyboard to Gamepad: the global
 * setting, or the user's choice for this cloud game. Remote Play has no per-title choice.
 */
export function streamUsesNativeMouseKeyboard(
    globalMouseKeyboard: boolean,
    nativeTitles: unknown,
    stream: { type: 'cloud' | 'home'; titleId?: string },
): boolean {
    if (globalMouseKeyboard) {
        return true
    }
    if (stream.type !== 'cloud' || !stream.titleId) {
        return false
    }
    return sanitizeNativeTitles(nativeTitles)[stream.titleId] === 'native'
}

// ---------------------------------------------------------------------------------------------------------------
// Runtime configuration

export interface GlobalMouseSettings {
    /** "Mouse moves the right stick": off disables mouse capture whatever the preset says. */
    enabled: boolean
    sensitivity: number
    invertY: boolean
}

export function presetToPadConfig(preset: KbmPreset, mouse: GlobalMouseSettings): VirtualPadConfig {
    const shape: MouseShape = {
        sensitivity: mouse.sensitivity,
        curve: preset.curve,
        push: preset.push,
        smoothingMs: preset.smoothingMs,
        invertY: mouse.invertY,
        yRatio: preset.yRatio,
        steerReturnMs: preset.steerReturnMs,
    }
    const feel: FeelConfig = {
        stickRampMs: preset.stickRampMs,
        triggerRampMs: preset.triggerRampMs,
        precisionPercent: preset.precisionPercent,
        comboDelayMs: preset.comboDelayMs,
    }
    return {
        bindings: preset.bindings,
        mouseMode: mouse.enabled ? preset.mouseMode : 'off',
        mouse: shape,
        feel,
    }
}

// ---------------------------------------------------------------------------------------------------------------
// One-time migration of the old key map

export interface KbmMigrationResult {
    userPresets: KbmPreset[]
    defaultPresetId: string
    migratedPreset?: KbmPreset
    unmapped: string[]
}

/**
 * The old key map (by KeyboardEvent.key) becomes a user preset when the user changed it, so no binding is lost.
 * An untouched map needs nothing: the built-in default preset replaces it.
 */
export function migrateLegacySettings(
    legacyMap: unknown,
    shippedDefaultMap: unknown,
    userPresets: readonly KbmPreset[],
    currentDefaultId: string | undefined,
    name: string,
    id = newUserPresetId(),
): KbmMigrationResult {
    const base = { userPresets: [...userPresets], defaultPresetId: currentDefaultId || DEFAULT_PRESET_ID, unmapped: [] as string[] }
    if (legacyMap === undefined || legacyMap === null || sameLegacyKeymap(legacyMap, shippedDefaultMap)) {
        return base
    }
    const { bindings, unmapped } = migrateLegacyKeymap(legacyMap)
    if (Object.keys(bindings).length === 0) {
        return { ...base, unmapped }
    }
    const action = getBuiltinPreset(DEFAULT_PRESET_ID) as KbmPreset
    // Keep the mouse buttons of the default preset for codes the old map did not use (the old map had no mouse)
    const merged: Bindings = { ...bindings }
    for (const [code, controls] of Object.entries(action.bindings)) {
        if (code.startsWith('Mouse') || code.startsWith('Wheel')) {
            merged[code] = merged[code] ?? controls
        }
    }
    const migrated = sanitizePreset({ ...action, id, name, builtIn: false, genre: undefined, bindings: merged }, id) as KbmPreset
    return {
        userPresets: [...userPresets, migrated].slice(0, MAX_USER_PRESETS),
        defaultPresetId: migrated.id,
        migratedPreset: migrated,
        unmapped,
    }
}
