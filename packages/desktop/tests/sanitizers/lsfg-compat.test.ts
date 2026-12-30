import {
    applyLsfgEnvironment,
    applyWindowFullscreenMode,
    lsfgLinuxAngleBackend,
    lsfgLinuxVulkanFeatures,
    lsfgWindowOptions,
    normalizeLsfgCompat,
} from '../../shared/lsfgCompat'

describe('lsfgCompat opt-in helpers', () => {
    it('defaults to false unless video_lsfg_compat is strictly true', () => {
        expect(normalizeLsfgCompat(undefined)).toBe(false)
        expect(normalizeLsfgCompat(null)).toBe(false)
        expect(normalizeLsfgCompat({})).toBe(false)
        expect(normalizeLsfgCompat({ video_lsfg_compat: 'true' })).toBe(false)
        expect(normalizeLsfgCompat({ video_lsfg_compat: false })).toBe(false)
        expect(normalizeLsfgCompat({ video_lsfg_compat: true })).toBe(true)
    })

    it('sets ENABLE_LSFG_VK=1 and Vulkan ANGLE switches only on Linux when enabled', () => {
        const linuxEnv: Record<string, string | undefined> = {}
        expect(applyLsfgEnvironment(linuxEnv, 'linux', true)).toBe(true)
        expect(linuxEnv.ENABLE_LSFG_VK).toBe('1')
        expect(lsfgLinuxVulkanFeatures('linux', true)).toEqual(['Vulkan', 'VulkanFromANGLE', 'DefaultANGLEVulkan'])
        expect(lsfgLinuxAngleBackend('linux', true)).toBe('vulkan')

        const overriddenEnv: Record<string, string | undefined> = { ENABLE_LSFG_VK: '0' }
        expect(applyLsfgEnvironment(overriddenEnv, 'linux', true)).toBe(false)
        expect(overriddenEnv.ENABLE_LSFG_VK).toBe('0')

        const disabledEnv: Record<string, string | undefined> = {}
        expect(applyLsfgEnvironment(disabledEnv, 'linux', false)).toBe(false)
        expect(disabledEnv.ENABLE_LSFG_VK).toBeUndefined()
        expect(lsfgLinuxVulkanFeatures('linux', false)).toEqual([])
        expect(lsfgLinuxAngleBackend('linux', false)).toBeUndefined()

        const winEnv: Record<string, string | undefined> = {}
        expect(applyLsfgEnvironment(winEnv, 'win32', true)).toBe(false)
        expect(winEnv.ENABLE_LSFG_VK).toBeUndefined()
        expect(lsfgLinuxVulkanFeatures('win32', true)).toEqual([])
        expect(lsfgLinuxAngleBackend('win32', true)).toBeUndefined()
    })

    it('uses maximized window without removing frame only on Windows when enabled and fullscreen is requested', () => {
        expect(lsfgWindowOptions('win32', true, true)).toEqual({
            fullscreen: false,
            maximizeAfterCreate: true,
        })
        expect(lsfgWindowOptions('win32', true, false)).toEqual({})
        expect(lsfgWindowOptions('win32', false, true)).toEqual({})
        expect(lsfgWindowOptions('linux', true, true)).toEqual({})
        expect(lsfgWindowOptions('darwin', true, true)).toEqual({})
    })

    it('keeps TV mode transitions consistent with LSFG compatibility on Windows', () => {
        const win = {
            setFullScreen: jest.fn(),
            maximize: jest.fn(),
            unmaximize: jest.fn(),
            isMaximized: jest.fn(() => true),
        }
        applyWindowFullscreenMode(win, 'win32', true, true)
        expect(win.setFullScreen).toHaveBeenCalledWith(false)
        expect(win.maximize).toHaveBeenCalledTimes(1)

        applyWindowFullscreenMode(win, 'win32', false, true)
        expect(win.unmaximize).toHaveBeenCalledTimes(1)

        applyWindowFullscreenMode(win, 'win32', true, false)
        expect(win.setFullScreen).toHaveBeenLastCalledWith(true)
    })
})
