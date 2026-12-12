import {
    cloudTitleId,
    detectStreamProfile,
    ownStreamValues,
    removeOverlay,
    STREAM_PROFILE_IDS,
    streamOverlay,
    streamProfileValues,
    titleStreamProfile,
    withTitleStreamProfile,
} from '../../shared/streamProfiles'
import { defaultSettings } from '../../renderer/context/userContext.defaults'

describe('Streaming profiles', () => {
    test('the default settings are the balanced profile', () => {
        expect(detectStreamProfile(defaultSettings)).toBe('balanced')
        expect({ ...defaultSettings, ...streamProfileValues('balanced') }).toEqual(defaultSettings)
    })

    test('every profile is recognised after applying it, and any other value is custom', () => {
        for (const id of STREAM_PROFILE_IDS) {
            const applied = { ...defaultSettings, video_frame_pacing: 'smooth', ...streamProfileValues(id) }
            expect(detectStreamProfile(applied)).toBe(id)
            expect(Object.keys(streamProfileValues(id)).every((key) => key in defaultSettings)).toBe(true)
            expect(detectStreamProfile({ ...applied, xcloud_bitrate: 7168 })).toBe('custom')
        }
        expect(detectStreamProfile({ ...defaultSettings, ...streamProfileValues('latency'), video_frame_pacing: 'auto' })).toBe('custom')
    })

    test('the own values can be put back after trying every profile', () => {
        const mine = { ...defaultSettings, xcloud_bitrate: 7168, stream_resolution: 1080, video_frame_pacing: 'smooth' }
        const kept = ownStreamValues(mine)
        const tried = STREAM_PROFILE_IDS.reduce((settings, id) => ({ ...settings, ...streamProfileValues(id) }), mine)
        expect({ ...tried, ...kept }).toEqual(mine)
    })

    test('per-game choices ignore unknown values and can be cleared', () => {
        const map = withTitleStreamProfile({ OLD: 'quality', BAD: 'nope' }, 'HALO', 'datasaver')
        expect(map).toEqual({ OLD: 'quality', HALO: 'datasaver' })
        expect(titleStreamProfile(map, 'HALO')).toBe('datasaver')
        expect(titleStreamProfile(map, 'constructor')).toBe('')
        expect(titleStreamProfile(undefined, 'HALO')).toBe('')
        expect(withTitleStreamProfile(map, 'HALO', '')).toEqual({ OLD: 'quality' })
        expect(withTitleStreamProfile(undefined, 'HALO', 'quality')).toEqual({ HALO: 'quality' })
    })

    test('a game profile only applies to its own cloud stream', () => {
        const settings = { ...defaultSettings, stream_title_profiles: { HALO: 'datasaver' } }
        expect(cloudTitleId('xcloud_HALO')).toBe('HALO')
        expect(streamOverlay(settings, 'xcloud_HALO')).toEqual(streamProfileValues('datasaver'))
        expect(streamOverlay(settings, 'xcloud_FORZA')).toEqual({})
        expect(streamOverlay(settings, 'HALO')).toEqual({})
        expect(streamOverlay(settings, undefined)).toEqual({})
    })

    test('changing something during the game never saves the game profile as the general settings', () => {
        const saved = { ...defaultSettings, video_frame_pacing: 'smooth', stream_title_profiles: { HALO: 'latency' } }
        const overlay = streamOverlay(saved, 'xcloud_HALO')
        const seen = { ...saved, ...overlay }

        expect(removeOverlay({ ...seen, stream_volume: 0.5 }, saved, overlay))
            .toEqual({ settings: { ...saved, stream_volume: 0.5 }, changed: [] })

        // A value changed on purpose is saved and stops being overridden
        const result = removeOverlay({ ...seen, video_frame_pacing: 'auto' }, saved, overlay)
        expect(result).toEqual({ settings: { ...saved, video_frame_pacing: 'auto' }, changed: ['video_frame_pacing'] })
        expect(streamOverlay(result.settings, 'xcloud_HALO', result.changed)).not.toHaveProperty('video_frame_pacing')
    })
})
