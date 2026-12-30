/**
 * Experimental opt-in compatibility helpers for external frame-generation tools:
 * - Linux/SteamOS: lsfg-vk via ENABLE_LSFG_VK=1 + Vulkan ANGLE presentation (only when explicitly enabled)
 * - Windows: Lossless Scaling borderless-style maximized window instead of exclusive fullscreen
 * Zero third-party binaries are bundled or invoked by XenonStream.
 */

export interface LsfgWindowOptions {
    fullscreen?: boolean
    maximizeAfterCreate?: boolean
}

export interface FullscreenWindowLike {
    setFullScreen: (flag: boolean) => void
    maximize?: () => void
    unmaximize?: () => void
    isMaximized?: () => boolean
}

export function normalizeLsfgCompat(settings: unknown): boolean {
    return (settings as { video_lsfg_compat?: unknown } | null | undefined)?.video_lsfg_compat === true
}

export function applyLsfgEnvironment(
    env: Record<string, string | undefined>,
    platform: string,
    enabled: boolean,
): boolean {
    if (platform !== 'linux' || enabled !== true || env.ENABLE_LSFG_VK !== undefined) {
        return false
    }
    env.ENABLE_LSFG_VK = '1'
    return true
}

export function lsfgLinuxVulkanFeatures(platform: string, enabled: boolean): string[] {
    if (platform === 'linux' && enabled === true) {
        return ['Vulkan', 'VulkanFromANGLE', 'DefaultANGLEVulkan']
    }
    return []
}

export function lsfgLinuxAngleBackend(platform: string, enabled: boolean): string | undefined {
    if (platform === 'linux' && enabled === true) {
        return 'vulkan'
    }
    return undefined
}

export function lsfgWindowOptions(
    platform: string,
    enabled: boolean,
    wantFullscreen: boolean,
): LsfgWindowOptions {
    if (platform === 'win32' && enabled === true && wantFullscreen === true) {
        return {
            fullscreen: false,
            maximizeAfterCreate: true,
        }
    }
    return {}
}

export function applyWindowFullscreenMode(
    win: FullscreenWindowLike,
    platform: string,
    fullscreen: boolean,
    lsfgEnabled: boolean,
): void {
    if (platform === 'win32' && lsfgEnabled === true) {
        win.setFullScreen(false)
        if (fullscreen) {
            win.maximize?.()
        } else if (win.isMaximized?.()) {
            win.unmaximize?.()
        }
        return
    }
    win.setFullScreen(fullscreen)
}
