/**
 * After a short pause in the network the WebRTC engine keeps a long audio buffer, while the picture always
 * plays with none: the sound then stays behind. These engine options make it ignore rare pauses and drop the
 * late audio, so it catches up sooner. The price is a short gap in the sound after a pause.
 * The engine reads them once, when the app starts.
 */
const AUDIO_SYNC_FIELD_TRIALS = [
    ['WebRTC-Audio-NetEqDelayManagerConfig', 'quantile:0.85'],
    ['WebRTC-Audio-NetEqSmartFlushing', 'enabled:true,target_level_threshold_ms:80,target_level_multiplier:2'],
]

/** Value for the engine's force-fieldtrials switch, or undefined to leave the engine as it is. */
export function audioSyncFieldTrials(settings: unknown): string | undefined {
    if ((settings as { audio_sync_priority?: unknown } | null | undefined)?.audio_sync_priority !== true) {
        return undefined
    }
    return AUDIO_SYNC_FIELD_TRIALS.map(([name, value]) => `${name}/${value}/`).join('')
}
