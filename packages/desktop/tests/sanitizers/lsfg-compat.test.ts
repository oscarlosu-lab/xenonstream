import { applyLsfgEnvironment, lsfgWindowOptions, normalizeLsfgCompat } from '../../shared/lsfgCompat'

describe('lsfgCompat opt-in helpers', () => {
    it('defaults to false unless video_lsfg_compat is strictly true', () => {
        expect(normalizeLsfgCompat(undefined)).toBe(false)
        expect(normalizeLsfgCompat(null)).toBe(false)
        expect(normalizeLsfgCompat({})).toBe(false)
        expect(normalizeLsfgCompat({ video_lsfg_compat: 'true' })).toBe(false)
        expect(normalizeLsfgCompat({ video_lsfg_compat: false })).toBe(false)
        expect(normalizeLsfgCompat({ video_lsfg_compat: true })).toBe(true)
    })

    it('sets ENABLE_LSFG_VK=1 only on Linux when enabled and not already overridden by user', () => {
        const linuxEnv: Record<string, string | undefined> = {}
        expect(applyLsfgEnvironment(linuxEnv, 'linux', true)).toBe(true)
        expect(linuxEnv.ENABLE_LSFG_VK).toBe('1')

        const overriddenEnv: Record<string, string | undefined> = { ENABLE_LSFG_VK: '0' }
        expect(applyLsfgEnvironment(overriddenEnv, 'linux', true)).toBe(false)
        expect(overriddenEnv.ENABLE_LSFG_VK).toBe('0')

        const disabledEnv: Record<string, string | undefined> = {}
        expect(applyLsfgEnvironment(disabledEnv, 'linux', false)).toBe(false)
        expect(disabledEnv.ENABLE_LSFG_VK).toBeUndefined()

        const winEnv: Record<string, string | undefined> = {}
        expect(applyLsfgEnvironment(winEnv, 'win32', true)).toBe(false)
        expect(winEnv.ENABLE_LSFG_VK).toBeUndefined()
    })

    it('uses borderless maximized window only on Windows when enabled and fullscreen is requested', () => {
        expect(lsfgWindowOptions('win32', true, true)).toEqual({
            fullscreen: false,
            frame: false,
            maximizeAfterCreate: true,
        })
        expect(lsfgWindowOptions('win32', true, false)).toEqual({})
        expect(lsfgWindowOptions('win32', false, true)).toEqual({})
        expect(lsfgWindowOptions('linux', true, true)).toEqual({})
        expect(lsfgWindowOptions('darwin', true, true)).toEqual({})
    })
})
