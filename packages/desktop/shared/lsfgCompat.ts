/**
 * Opt-in compatibility helpers for external frame-generation tools:
 * - Linux/SteamOS: lsfg-vk via ENABLE_LSFG_VK=1 (only when explicitly enabled and not already set)
 * - Windows: Lossless Scaling borderless fullscreen instead of exclusive fullscreen
 * Zero third-party binaries are bundled or invoked by XenonStream.
 */

export interface LsfgWindowOptions {
    fullscreen?: boolean
    frame?: boolean
    maximizeAfterCreate?: boolean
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

export function lsfgWindowOptions(
    platform: string,
    enabled: boolean,
    wantFullscreen: boolean,
): LsfgWindowOptions {
    if (platform === 'win32' && enabled === true && wantFullscreen === true) {
        return {
            fullscreen: false,
            frame: false,
            maximizeAfterCreate: true,
        }
    }
    return {}
}
