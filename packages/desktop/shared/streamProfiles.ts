// Streaming profiles: named sets of the existing streaming settings, plus an optional profile per cloud game.
// Pure functions only, so they can be unit tested without Electron.

export type StreamProfileId = 'balanced' | 'datasaver' | 'latency' | 'quality'

export const STREAM_PROFILE_IDS: readonly StreamProfileId[] = ['balanced', 'datasaver', 'latency', 'quality']

type SettingsLike = Record<string, any>

/** `balanced` equals the defaults. Bitrates are in kbps (0 = no limit); resolution 0 lets the service choose. */
const PROFILE_VALUES: Record<StreamProfileId, SettingsLike> = {
    balanced: { xcloud_bitrate: 0, xhome_bitrate: 0, stream_resolution: 0 },
    datasaver: { xcloud_bitrate: 5120, xhome_bitrate: 5120, stream_resolution: 720 },
    // Frame pacing holds frames back to even them out, so it is the one picture setting this profile turns off.
    latency: { xcloud_bitrate: 10240, xhome_bitrate: 10240, stream_resolution: 1080, video_frame_pacing: 'off' },
    quality: { xcloud_bitrate: 0, xhome_bitrate: 0, stream_resolution: 1440 },
}

function own(object: unknown, key: string): any {
    return object !== null && typeof object === 'object' && Object.prototype.hasOwnProperty.call(object, key)
        ? (object as SettingsLike)[key]
        : undefined
}

export function isStreamProfileId(value: unknown): value is StreamProfileId {
    return typeof value === 'string' && (STREAM_PROFILE_IDS as readonly string[]).includes(value)
}

export function streamProfileValues(id: StreamProfileId): SettingsLike {
    return { ...PROFILE_VALUES[id] }
}

/** The user's own values of every setting a profile can change, so they can be put back. */
export function ownStreamValues(settings: SettingsLike): SettingsLike {
    const keys = new Set(STREAM_PROFILE_IDS.flatMap((id) => Object.keys(PROFILE_VALUES[id])))
    return Object.fromEntries([...keys].map((key) => [key, settings[key]]))
}

/** The profile whose values are all in effect, or `custom`. */
export function detectStreamProfile(settings: SettingsLike): StreamProfileId | 'custom' {
    return STREAM_PROFILE_IDS.find((id) => Object.entries(PROFILE_VALUES[id])
        .every(([key, value]) => settings[key] === value)) ?? 'custom'
}

/** Title id of a cloud stream route (`xcloud_<titleId>`), or '' for a console. */
export function cloudTitleId(serverId: unknown): string {
    return typeof serverId === 'string' && serverId.startsWith('xcloud_') ? serverId.slice('xcloud_'.length) : ''
}

/** The profile picked for one game, or '' when it follows the general settings. */
export function titleStreamProfile(titleProfiles: unknown, titleId: string): StreamProfileId | '' {
    const value = titleId === '' ? undefined : own(titleProfiles, titleId)
    return isStreamProfileId(value) ? value : ''
}

/** A copy of the per-game map with one game changed; anything that is not a profile removes the entry. */
export function withTitleStreamProfile(titleProfiles: unknown, titleId: string, id: unknown): Record<string, StreamProfileId> {
    const next: Record<string, StreamProfileId> = {}
    for (const [key, value] of Object.entries((titleProfiles ?? {}) as SettingsLike)) {
        if (key !== titleId && isStreamProfileId(value)) {
            next[key] = value
        }
    }
    if (titleId !== '' && isStreamProfileId(id)) {
        next[titleId] = id
    }
    return next
}

/** Values that replace the general settings while a game with its own profile is streaming. */
export function streamOverlay(settings: SettingsLike, serverId: unknown, changedKeys: readonly string[] = []): SettingsLike {
    const id = titleStreamProfile(settings.stream_title_profiles, cloudTitleId(serverId))
    if (id === '') {
        return {}
    }
    const overlay = streamProfileValues(id)
    for (const key of changedKeys) {
        delete overlay[key]
    }
    return overlay
}

/**
 * Settings to save when the page saw `saved` with `overlay` on top. Untouched overlay values go back to the general
 * ones, so a game's profile never leaks into them; `changed` lists the overlay keys the user did change.
 */
export function removeOverlay(next: SettingsLike, saved: SettingsLike, overlay: SettingsLike): { settings: SettingsLike; changed: string[] } {
    const settings = { ...next }
    const changed: string[] = []
    for (const key of Object.keys(overlay)) {
        if (settings[key] === overlay[key]) {
            settings[key] = saved[key]
        } else {
            changed.push(key)
        }
    }
    return { settings, changed }
}
