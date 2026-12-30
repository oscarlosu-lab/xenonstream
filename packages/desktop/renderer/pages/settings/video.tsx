import React from 'react'
import Head from 'next/head'
import SettingsSidebar from '../../components/settings/sidebar'
import Card from '../../components/ui/card'
import AudioDeviceSelect from '../../components/ui/audiodeviceselect'
import Button from '../../components/ui/button'
import Ipc from '../../lib/ipc'
import { useAudioDevices } from '../../lib/audiodevices'
import { useSettings } from '../../context/userContext'
import { defaultSettings } from '../../context/userContext.defaults'
import { normalizeUpscalerMode } from '../../../lib/videoUpscaler'
import { normalizeFramePacingMode } from '../../../lib/framePacer'
import { getPresetHdrValues, HdrPreset, normalizeHdrMode, normalizeHdrPreset } from '../../../lib/videoHdr'
import { useTranslation } from 'react-i18next'
import { askConfirm } from '../../lib/confirm'


function SettingsVideo() {
    const { settings, setSettings} = useSettings()
    const { t } = useTranslation()
    const audioDevices = useAudioDevices()

    React.useEffect(() => {
    //
    })

    function setVideoSize(e){
        setSettings({
            ...settings,
            video_size: e,
        })
    }

    function forceLowResolution(){
        Ipc.send('settings', 'setLowResolution').then(() => {
            console.log('Resizing main window...')
            setSettings({
                ...settings,
                app_lowresolution: (!settings.app_lowresolution),
            })
        })
    }

    const activeUpscaler = normalizeUpscalerMode(settings.video_upscaler, settings.clarity_boost_strength)
    const activeFramePacing = normalizeFramePacingMode(settings.video_frame_pacing)
    const activeHdrMode = normalizeHdrMode(settings.video_hdr_mode)
    const activeHdrPreset = normalizeHdrPreset(settings.video_hdr_preset)

    function setFramePacingMode(mode: string){
        setSettings({
            ...settings,
            video_frame_pacing: normalizeFramePacingMode(mode),
        })
    }

    function setHdrMode(mode: string){
        setSettings({
            ...settings,
            video_hdr_mode: normalizeHdrMode(mode),
        })
    }

    function setHdrPreset(preset: string){
        const normalized = normalizeHdrPreset(preset) as HdrPreset
        const presetValues = getPresetHdrValues(normalized)
        setSettings({
            ...settings,
            video_hdr_preset: normalized,
            video_hdr_highlight_boost: presetValues.highlightBoost,
            video_hdr_vibrance: presetValues.vibrance,
            video_hdr_black_crush: presetValues.blackCrush,
        })
    }

    function setClarityBoost(e){
        setSettings({
            ...settings,
            clarity_boost_strength: parseFloat(e.target.value),
        })
    }

    function setUpscalerMode(mode: string){
        setSettings({
            ...settings,
            video_upscaler: mode,
        })
    }

    function setUpscalerSharpness(e){
        setSettings({
            ...settings,
            video_upscaler_sharpness: parseFloat(e.target.value),
        })
    }

    function setAudioEnabled(){
        setSettings({
            ...settings,
            audio_enabled: (!settings.audio_enabled),
        })
    }

    function setVideoEnabled(){
        setSettings({
            ...settings,
            video_enabled: (!settings.video_enabled),
        })
    }

    function setFpsOverlayEnabled(){
        setSettings({
            ...settings,
            stream_fps_overlay: (!settings.stream_fps_overlay),
        })
    }

    async function resetDefaults(){
        if(!(await askConfirm(t('settings.common.resetDefaultsConfirm'), t('settings.common.resetDefaultsBtn')))) return

        setSettings({
            ...settings,
            video_enabled: defaultSettings.video_enabled,
            audio_enabled: defaultSettings.audio_enabled,
            audio_sync_priority: defaultSettings.audio_sync_priority,
            video_size: defaultSettings.video_size,
            app_lowresolution: defaultSettings.app_lowresolution,
            clarity_boost_strength: defaultSettings.clarity_boost_strength,
            video_upscaler: defaultSettings.video_upscaler,
            video_upscaler_sharpness: defaultSettings.video_upscaler_sharpness,
            video_frame_pacing: defaultSettings.video_frame_pacing,
            video_hdr_mode: defaultSettings.video_hdr_mode,
            video_hdr_preset: defaultSettings.video_hdr_preset,
            video_hdr_peak_nits: defaultSettings.video_hdr_peak_nits,
            video_hdr_highlight_boost: defaultSettings.video_hdr_highlight_boost,
            video_hdr_vibrance: defaultSettings.video_hdr_vibrance,
            video_hdr_black_crush: defaultSettings.video_hdr_black_crush,
            video_hdr_wayland: defaultSettings.video_hdr_wayland,
            video_lsfg_compat: defaultSettings.video_lsfg_compat,
            stream_fps_overlay: defaultSettings.stream_fps_overlay,
        })
    }

    return (
        <React.Fragment>
            <Head>
                <title>XenonStream - {t('settings.videoAudio.pageTitle')}</title>
            </Head>

            <SettingsSidebar>
                <Card>
                    <h1>{t('settings.videoAudio.title')}</h1>

                    <p>
                        <label>{t('settings.videoAudio.disableVideoLabel')}</label>
                        <span style={{ minWidth: 0 }}>
                            <input type='checkbox' aria-label={t('settings.videoAudio.disableVideoLabel')} onChange={ setVideoEnabled } checked={!settings.video_enabled} />
                        </span>
                    </p>

                    <p>
                        <label>{t('settings.videoAudio.aspectSizeLabel')}</label>
                        <select value={ settings.video_size } onChange={(e) => {
                            setVideoSize(e.target.value)
                        }}>
                            <option value='default'>{t('settings.videoAudio.aspectSizeValueDefault')}</option>
                            <option value='stretch'>{t('settings.videoAudio.aspectSizeValueStretch')}</option>
                            <option value='zoom'>{t('settings.videoAudio.aspectSizeValueZoom')}</option>
                        </select>
                    </p>

                    <p>
                        <label>{t('settings.videoAudio.forceLowResLabel')}</label>
                        <span style={{ minWidth: 0 }}>
                            <input type='checkbox' aria-label={t('settings.videoAudio.forceLowResLabel')} onChange={ forceLowResolution } checked={settings.app_lowresolution} />
                        </span><br />
                        <small>{t('settings.videoAudio.forceLowResDescription')}</small>
                    </p>

                    <p>
                        <label>{t('settings.videoAudio.upscalerLabel')}</label>
                        <select value={ activeUpscaler } onChange={(e) => {
                            setUpscalerMode(e.target.value)
                        }}>
                            <option value='off'>{t('settings.videoAudio.upscalerModeOff')}</option>
                            <option value='rtx_vsr'>{t('settings.videoAudio.upscalerModeRtxVsr')}</option>
                            <option value='clarity'>{t('settings.videoAudio.upscalerModeClarity')}</option>
                            <option value='cas'>{t('settings.videoAudio.upscalerModeCas')}</option>
                            <option value='fsr1'>{t('settings.videoAudio.upscalerModeFsr1')}</option>
                        </select>
                        <br />
                        <small>{t('settings.videoAudio.upscalerDescription')}</small>
                    </p>

                    {(activeUpscaler === 'cas' || activeUpscaler === 'fsr1') && (
                        <p>
                            <label>{t('settings.videoAudio.upscalerSharpnessLabel')}</label>
                            <input type='range' min='0' max='1' step='0.05' value={settings.video_upscaler_sharpness ?? 0.5} onChange={ setUpscalerSharpness } />
                            ({ settings.video_upscaler_sharpness ?? 0.5 })
                        </p>
                    )}

                    {activeUpscaler === 'clarity' && (
                        <p>
                            <label>{t('settings.videoAudio.clarityBoostLabel')}</label>
                            <input type='range' min='0' max='1' step='0.05' value={settings.clarity_boost_strength} onChange={ setClarityBoost } />
                            ({ settings.clarity_boost_strength })
                            <br />
                            <small>{t('settings.videoAudio.clarityBoostDescription')}</small>
                        </p>
                    )}

                    <p>
                        <label>{t('settings.videoAudio.framePacingLabel')}</label>
                        <select value={ activeFramePacing } onChange={(e) => {
                            setFramePacingMode(e.target.value)
                        }}>
                            <option value='off'>{t('settings.videoAudio.framePacingOff')}</option>
                            <option value='auto'>{t('settings.videoAudio.framePacingAuto')}</option>
                            <option value='smooth'>{t('settings.videoAudio.framePacingSmooth')}</option>
                        </select>
                        <br />
                        <small>{t('settings.videoAudio.framePacingDescription')}</small>
                    </p>

                    <p>
                        <label>{t('settings.videoAudio.hdrLabel')}</label>
                        <select value={ activeHdrMode } onChange={(e) => {
                            setHdrMode(e.target.value)
                        }}>
                            <option value='off'>{t('settings.videoAudio.hdrOff')}</option>
                            <option value='auto'>{t('settings.videoAudio.hdrAuto')}</option>
                            <option value='pseudo'>{t('settings.videoAudio.hdrPseudo')}</option>
                            <option value='native'>{t('settings.videoAudio.hdrNative')}</option>
                        </select>
                        <br />
                        <small>{t('settings.videoAudio.hdrDescription')}</small>
                    </p>

                    {activeHdrMode !== 'off' && (
                        <>
                            <p>
                                <label>{t('settings.videoAudio.hdrPresetLabel')}</label>
                                <select value={ activeHdrPreset } onChange={(e) => {
                                    setHdrPreset(e.target.value)
                                }}>
                                    <option value='natural'>{t('settings.videoAudio.hdrPresetNatural')}</option>
                                    <option value='balanced'>{t('settings.videoAudio.hdrPresetBalanced')}</option>
                                    <option value='vivid'>{t('settings.videoAudio.hdrPresetVivid')}</option>
                                </select>
                            </p>

                            <p>
                                <label>{t('settings.videoAudio.hdrPeakNitsLabel')}</label>
                                <input type='range' min='200' max='2000' step='50' value={settings.video_hdr_peak_nits ?? 600} onChange={(e) => {
                                    setSettings({ ...settings, video_hdr_peak_nits: Number(e.target.value) })
                                }} />
                                ({ settings.video_hdr_peak_nits ?? 600 } nits)
                            </p>

                            <p>
                                <label>{t('settings.videoAudio.hdrHighlightBoostLabel')}</label>
                                <input type='range' min='0' max='1' step='0.05' value={settings.video_hdr_highlight_boost ?? 0.35} onChange={(e) => {
                                    setSettings({ ...settings, video_hdr_highlight_boost: parseFloat(e.target.value) })
                                }} />
                                ({ settings.video_hdr_highlight_boost ?? 0.35 })
                            </p>

                            <p>
                                <label>{t('settings.videoAudio.hdrVibranceLabel')}</label>
                                <input type='range' min='0' max='1' step='0.05' value={settings.video_hdr_vibrance ?? 0.2} onChange={(e) => {
                                    setSettings({ ...settings, video_hdr_vibrance: parseFloat(e.target.value) })
                                }} />
                                ({ settings.video_hdr_vibrance ?? 0.2 })
                            </p>

                            <p>
                                <label>{t('settings.videoAudio.hdrWaylandLabel')}</label>
                                <span style={{ minWidth: 0 }}>
                                    <input type='checkbox' aria-label={t('settings.videoAudio.hdrWaylandLabel')} checked={Boolean(settings.video_hdr_wayland)} onChange={() => {
                                        setSettings({ ...settings, video_hdr_wayland: !settings.video_hdr_wayland })
                                    }} />
                                </span>
                            </p>
                        </>
                    )}

                    <p>
                        <label>{t('settings.videoAudio.fpsOverlayLabel')}</label>
                        <span style={{ minWidth: 0 }}>
                            <input type='checkbox' aria-label={t('settings.videoAudio.fpsOverlayLabel')} onChange={ setFpsOverlayEnabled } checked={Boolean(settings.stream_fps_overlay)} />
                        </span><br />
                        <small>{t('settings.videoAudio.fpsOverlayDescription')}</small>
                    </p>

                    <p>
                        <label htmlFor='setting-lsfg-compat' style={{ width: 'auto', minWidth: 0, maxWidth: 'calc(100% - 34px)' }}>{t('settings.videoAudio.lsfgCompatLabel')}</label>
                        <span style={{ minWidth: 0 }}>
                            <input id='setting-lsfg-compat' type='checkbox' aria-label={t('settings.videoAudio.lsfgCompatLabel')} checked={Boolean(settings.video_lsfg_compat)} onChange={() => {
                                setSettings({ ...settings, video_lsfg_compat: !settings.video_lsfg_compat })
                            }} />
                        </span><br />
                        <small>{t('settings.videoAudio.lsfgCompatDescription')}</small>
                    </p>
                </Card>

                <Card>
                    <h1>{t('settings.videoAudio.audioTitle')}</h1>

                    <p>
                        <label>{t('settings.videoAudio.disableAudioLabel')}</label>
                        <span style={{ minWidth: 0 }}>
                            <input type='checkbox' aria-label={t('settings.videoAudio.disableAudioLabel')} onChange={ setAudioEnabled } checked={!settings.audio_enabled} />
                        </span>
                    </p>

                    <p>
                        <label>{t('settings.videoAudio.audioSyncLabel')}</label>
                        <span style={{ minWidth: 0 }}>
                            <input type='checkbox' aria-label={t('settings.videoAudio.audioSyncLabel')} checked={settings.audio_sync_priority === true} onChange={() => {
                                setSettings({ ...settings, audio_sync_priority: !settings.audio_sync_priority })
                            }} />
                        </span><br />
                        <small>{t('settings.videoAudio.audioSyncDescription')}</small>
                    </p>

                    <p>
                        <label>{t('settings.videoAudio.outputDeviceLabel')}</label>
                        <AudioDeviceSelect devices={audioDevices.outputs} value={settings.audio_output_device} onChange={(deviceId) => {
                            setSettings({
                                ...settings,
                                audio_output_device: deviceId,
                            })
                        }} />
                    </p>

                    <p>
                        <label>{t('settings.videoAudio.inputDeviceLabel')}</label>
                        <AudioDeviceSelect devices={audioDevices.inputs} value={settings.audio_input_device} onChange={(deviceId) => {
                            setSettings({
                                ...settings,
                                audio_input_device: deviceId,
                            })
                        }} />
                    </p>
                </Card>

                <p style={{ textAlign: 'end' }}>
                    <Button onClick={ resetDefaults } className='btn-small' label={ t('settings.common.resetDefaultsBtn') }></Button>
                </p>
            </SettingsSidebar>


        </React.Fragment>
    )
}

export default SettingsVideo
