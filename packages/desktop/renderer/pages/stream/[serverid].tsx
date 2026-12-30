import React from 'react'
import Head from 'next/head'
import { useRouter } from 'next/router'
import xCloudPlayer from 'xbox-xcloud-player'

import { useSettings } from '../../context/userContext'
import StreamComponent from '../../components/ui/streamcomponent'
import StreamPreload from '../../components/ui/streampreload'
import StreamEndDialog, { notifyStreamEndDialog, StreamRecoveringBanner } from '../../components/ui/streamenddialog'
import Ipc from '../../lib/ipc'
import { startCloudPlaytime } from '../../lib/cloudPlaytime'
import { parseKeepaliveDisconnect } from '../../../shared/disconnectReason'
import { actionOnClosed, causeFromServerReason, causeFromStartError, formatEndDetails, STREAM_RECOVERY_TIMEOUT_MS, type StreamEndCause } from '../../../shared/streamEnd'
import CompactGamepadDriver from '../../lib/gamepaddriver'
import { normalizeMenuShortcutPreset } from '../../../shared/gamepadShortcut'
import { sanitizeGyroConfig } from '../../../shared/gyroProcessor'
import { setMouseSensitivity } from '../../lib/mousesensitivitypatch'
import { applyKeyboardSticks } from '../../lib/keyboardsticks'
import { streamFromServerId, streamUsesNativeMouseKeyboard } from '../../../shared/kbmPresets'
import { applyEscapeAsHome, pressHomeButton } from '../../lib/escapekey'
import { applyRemoteOfferErrorHandling, applySystemUiSupport, clearSystemUiOverlays, SYSTEM_UI_CAPABILITIES } from '../../lib/systemui'
import { applyLowLatencyReceivers, filterIceCandidates, followConsolePicture, logIceList, logSelectedIcePath, logStreamPath, waitForIceToSend, watchStartupAudioJitter } from '../../lib/streamPath'
import { beginLaunch, earlyIceAllowed, legacyLaunchEnabled, markLaunch, recordEarlyIceFailure, reportLaunch, setMainLaunchMarks, watchFirstVideoFrame } from '../../lib/launchTiming'
import { configureStreamResolution, sendResolutionPreference } from '../../lib/streamresolution'
import { ResolutionFallbackHandle, shouldArmResolutionFallback, startResolutionFallbackWatch } from '../../../shared/resolutionFallback'
import { waitForPictureHeight } from '../../lib/pictureReady'
import { waitsForChosenPicture } from '../../../shared/streamLaunch'
import { CLARITY_SVG_FILTER_ID, getClaritySharpenKernel, getClarityVideoFilter } from '../../../lib/clarityBoost'
import { clampSharpness, normalizeUpscalerMode, VideoSizeMode, WebGLVideoUpscaler } from '../../../lib/videoUpscaler'
import { normalizeFramePacingMode, VideoFramePacer } from '../../../lib/framePacer'
import { clampHdrConfig, detectHdrDisplay, normalizeHdrMode, resolveActiveHdrMode } from '../../../lib/videoHdr'
import { applyVideoCodecPreferences, DEFAULT_H264_PROFILES } from '../../../lib/codecPreference'
import { useTranslation } from 'react-i18next'

function Stream() {
    const router = useRouter()
    const { settings } = useSettings()
    const { t } = useTranslation()

    const [xPlayer, setxPlayer] = React.useState<xCloudPlayer | undefined>(undefined)
    const [sessionId, setSessionId] = React.useState('')
    const [queueTime, setQueueTime] = React.useState(0)
    const [queuePosition, setQueuePosition] = React.useState(0)

    const startingSessionRef = React.useRef(false)
    const disconnectRequestedRef = React.useRef(false)
    const streamStateIntervalRef = React.useRef<ReturnType<typeof setInterval> | undefined>(undefined)
    const upscalerRef = React.useRef<WebGLVideoUpscaler | null>(null)
    const framePacerRef = React.useRef<VideoFramePacer | null>(null)
    const upscalerContextFlagsRef = React.useRef<{ nativeAlpha: boolean; externalFrameDriven: boolean } | null>(null)
    const [splitCompare, setSplitCompare] = React.useState(false)
    const [splitPosition, setSplitPosition] = React.useState(0.5)
    // Set when the stream ends without the user asking: the page shows why instead of leaving silently.
    const [streamEnd, setStreamEnd] = React.useState<{ cause: StreamEndCause; details?: string } | undefined>(undefined)
    const streamEndRef = React.useRef(false)
    const stopStreamRef = React.useRef<Promise<unknown>>(Promise.resolve())
    const [recovering, setRecovering] = React.useState(false)
    const recoveryTimerRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    const [fallbackResolution, setFallbackResolution] = React.useState<number | undefined>(undefined)
    const [fallbackNotice, setFallbackNotice] = React.useState(false)
    const fallbackTriggeredRef = React.useRef(false)
    const activeResolution = fallbackResolution ?? settings.stream_resolution

    React.useEffect(() => {
        if (!fallbackNotice) {
            return
        }
        const timer = setTimeout(() => setFallbackNotice(false), 8000)
        return () => clearTimeout(timer)
    }, [fallbackNotice])

    React.useEffect(() => {
        // Lets the app turn pad navigation on for the dialog while the stream route is open.
        notifyStreamEndDialog(streamEnd !== undefined)
    }, [streamEnd])

    React.useEffect(() => () => {
        notifyStreamEndDialog(false)
    }, [])

    React.useEffect(() => {
        if (!router.query.serverid || xPlayer !== undefined) {
            return
        }

        let isMounted = true

        // Detect stream type and title / server id
        let streamType = 'home'
        let serverId = router.query.serverid as string
        if(serverId.substr(0, 6) === 'xcloud'){
            streamType = 'cloud'
            serverId = serverId.substr(7)
        }

        if(sessionId === '') {
            if(startingSessionRef.current) {
                return
            }
            startingSessionRef.current = true
            beginLaunch()

            const launchStream = () => {
                if(!isMounted) {
                    startingSessionRef.current = false
                    return
                }
                // Stream is not ready yet, lets start it...
                Ipc.send('streaming', 'startStream', {
                    type: streamType,
                    target: serverId,
                    resolution: activeResolution,
                    legacyLaunch: legacyLaunchEnabled(),
                }).then((result:string) => {
                    if(!isMounted) {
                        return
                    }
                    console.log('StartStream session:', result)
                    markLaunch('session-id-received')
                    disconnectRequestedRef.current = false
                    setSessionId(result)

                }).catch((error) => {
                    startingSessionRef.current = false
                    if(!isMounted) {
                        return
                    }
                    console.log('Failed to start stream:', error)
                    const cause = causeFromStartError(error)
                    endWith(cause, cause === 'notIncluded' ? undefined : error)
                })
            }

            // Wait briefly for any previous session stopStream to finish (e.g. 1440p -> 1080p fallback reconnect).
            if (disconnectRequestedRef.current) {
                let waitTimer: ReturnType<typeof setTimeout> | undefined
                Promise.race([
                    stopStreamRef.current.catch(() => undefined),
                    new Promise<void>((resolve) => {
                        waitTimer = setTimeout(resolve, 3000)
                    }),
                ]).finally(() => {
                    if (waitTimer !== undefined) {
                        clearTimeout(waitTimer)
                        waitTimer = undefined
                    }
                }).then(launchStream, launchStream)
            } else {
                launchStream()
            }
            return () => {
                isMounted = false
            }
        }

        let settled = false
        let fallbackPoll: ReturnType<typeof setInterval> | undefined
        let stateListener: any

        const stopWatching = () => {
            settled = true
            if(fallbackPoll !== undefined){
                clearInterval(fallbackPoll)
                if(streamStateIntervalRef.current === fallbackPoll) {
                    streamStateIntervalRef.current = undefined
                }
                fallbackPoll = undefined
            }
            if(stateListener !== undefined){
                Ipc.removeListener('streaming', stateListener)
                stateListener = undefined
            }
        }

        const handleSession = (session:any) => {
            if(!isMounted || settled || session === undefined || session === null) {
                return
            }
            setMainLaunchMarks(session.launchMarks)

            switch(session.playerState){
                case 'pending':
                    // Waiting for console to start
                    break

                case 'started':
                    // Console is ready
                    stopWatching()
                    markLaunch('player-create')

                    // Start xPlayer interface
                    // Native mouse and keyboard: the global setting, or the user's choice for this cloud game
                    const nativeMouseKeyboard = streamUsesNativeMouseKeyboard(settings.input_mousekeyboard === true, settings.input_kbm_native_titles, streamFromServerId(router.query.serverid))
                    setMouseSensitivity(settings.input_mouse_sensitivity)
                    applyKeyboardSticks()
                    applySystemUiSupport()
                    applyEscapeAsHome()
                    applyRemoteOfferErrorHandling()
                    setxPlayer(new xCloudPlayer('streamComponent', {
                        ui_systemui: SYSTEM_UI_CAPABILITIES,
                        input_touch: settings.input_touch || false,
                        input_mousekeyboard: nativeMouseKeyboard,
                        input_legacykeyboard: !(settings.input_newgamepad || nativeMouseKeyboard),
                        input_driver: new CompactGamepadDriver({
                            localCoopEnabled: Boolean(settings.input_local_coop),
                            buttonRemap: settings.input_gamepad_remap,
                            vibrationStrength: settings.controller_vibration_strength,
                            menuComboPreset: normalizeMenuShortcutPreset(settings.input_menu_shortcut),
                            gyroConfig: sanitizeGyroConfig(settings),
                        }),
                        input_mousekeyboard_config: settings.input_mousekeyboard_config !== undefined ? {
                            _keymapping: settings.input_mousekeyboard_config,
                        } : undefined as any,
                    }))
                    break

                case 'failed':
                    // Error
                    stopWatching()
                    reportLaunch('failed')

                    console.log('Full stream error:', session.errorDetails)
                    // "WaitingForServerToRegister" means the console is not connected to the Xbox servers.
                    endWith(
                        (session.errorDetails?.code === 'WNSError' && String(session.errorDetails?.message ?? '').includes('WaitingForServerToRegister')) ? 'consoleOffline' : 'startFailed',
                        session.errorDetails,
                    )
                    break

                case 'queued': {
                    // Waiting in queue
                    const waitSeconds = session.queue?.waitSeconds ?? session.waitingTimes?.estimatedTotalWaitTimeInSeconds
                    if(typeof waitSeconds === 'number' && waitSeconds > 0){
                        setQueueTime((current) => current === 0 ? waitSeconds : current)
                    }
                    if(typeof session.queue?.position === 'number' && session.queue.position > 0){
                        setQueuePosition(session.queue.position)
                    }
                    break
                }
            }
        }

        // A single failed poll is not fatal; three in a row end the launch with a clear message.
        let pollFailures = 0
        const onPollFailed = (error: unknown) => {
            if(!isMounted || settled) {
                return
            }
            pollFailures++
            console.log('Failed to get player state:', error)
            if(pollFailures >= 3){
                stopWatching()
                endWith('startFailed', error)
            }
        }
        const pollState = () => {
            Ipc.send('streaming', 'getPlayerState', {
                sessionId: sessionId,
            }).then((session:any) => {
                if(session === undefined || session === null){
                    // The server closed the session while it was waiting: without this the loading screen stays forever.
                    onPollFailed(undefined)
                    return
                }
                pollFailures = 0
                handleSession(session)
            }).catch(onPollFailed)
        }

        if(legacyLaunchEnabled()){
            // Old behaviour (A/B measurements): poll every 1000 ms, no push.
            fallbackPoll = setInterval(pollState, 1000)
            streamStateIntervalRef.current = fallbackPoll
        } else {
            // Main pushes every state change; the slow poll only covers a missed event.
            stateListener = Ipc.onAction('streaming', 'onPlayerState', (event, session:any) => {
                if(session?.id === sessionId){
                    handleSession(session)
                }
            })
            fallbackPoll = setInterval(pollState, 3000)
            streamStateIntervalRef.current = fallbackPoll
            pollState()
        }

        return () => {
            isMounted = false
            stopWatching()
        }
    }, [router.query.serverid, sessionId, xPlayer, activeResolution])

    React.useEffect(() => {
        if(xPlayer === undefined){
            return
        }

        let isUnmounting = false
        const iceSignal = { cancelled: false }
        let keepaliveInterval: ReturnType<typeof setInterval> | undefined
        let pathLogInterval: ReturnType<typeof setInterval> | undefined
        let stopFollowingPicture: (() => void) | undefined
        let stopPictureWait: (() => void) | undefined
        let stopStartupAudioProbe: (() => void) | undefined
        let fallbackWatch: ResolutionFallbackHandle | undefined
        let pictureShown = false
        // Cloud play time counts from the first picture (queue and pre-roll ads are left out) until the stream ends.
        let stopCloudPlaytime: (() => void) | undefined

        const streamType = (typeof router.query.serverid === 'string' && router.query.serverid.substr(0, 6) === 'xcloud') ? 'cloud' : 'home'
        const holder = document.getElementById('streamComponentHolder')
        if(holder !== null){
            const safeSize = String(settings.video_size ?? 'default').replace(/[^a-zA-Z0-9_-]/g, '')
            const streamDiv = document.createElement('div')
            streamDiv.id = 'streamComponent'
            streamDiv.className = 'size_' + safeSize
            holder.innerHTML = ''
            holder.appendChild(streamDiv)
        }
        xPlayer.bind()
        if(activeResolution > 0){
            configureStreamResolution(xPlayer, activeResolution)
        }

        // Set bitrates & video codec profiles
        const targetBitrate = (streamType === 'cloud') ? settings.xcloud_bitrate : settings.xhome_bitrate
        if(targetBitrate > 0){
            xPlayer.setVideoBitrate(targetBitrate)
        }

        const effectiveVideoProfiles = (settings.video_profiles && settings.video_profiles.length > 0)
            ? settings.video_profiles
            : DEFAULT_H264_PROFILES // Prefer H.264 High (4d), fallback Main (42e) / Baseline (420)
        // Apply ordered codec preferences directly on the video transceiver so H.264 fallback
        // and RTX/RED/ULPFEC packet-loss resilience codecs are always preserved.
        const offeredCodecs = applyVideoCodecPreferences(xPlayer, settings.video_codec, effectiveVideoProfiles)
        const offeredMimeTypes = offeredCodecs.map((codec) => codec.mimeType).filter((mime, index, all) => all.indexOf(mime) === index)
        logStreamPath(`video codec setting=${settings.video_codec || 'h264'} offered=${offeredMimeTypes.join(',') || '(library default)'}`)

        // Stream is ready so we start the player
        xPlayer.setControllerRumble(settings.controller_vibration)
        xPlayer.setSdpHandler((client, offer) => {
            if(isUnmounting){
                return
            }
            Ipc.send('streaming', 'sendChatSdp', {
                sessionId: sessionId,
                sdp: offer.sdp,
            }).then((sdpResponse) => {
                if(isUnmounting){
                    return
                }
                xPlayer.setRemoteOffer(sdpResponse.sdp)

            }).catch((error) => {
                if(isUnmounting){
                    return
                }
                // The chat channel is optional: the stream itself can still start.
                console.log('ChatSDP Exchange error:', error)
            })
        })

        const peer: RTCPeerConnection | undefined = xPlayer._webrtcClient
        const allowEarlyIce = earlyIceAllowed() && !legacyLaunchEnabled()
        let usedEarlyIce = false
        let peerConnected = false
        const stopRecovery = () => {
            clearRecoveryTimer()
            setRecovering(false)
        }
        const stopFrameWatch = watchFirstVideoFrame(
            peer,
            () => xPlayer._videoComponent?._videoRender ?? document.querySelector('#streamComponent video'),
            () => {
                if(isUnmounting){
                    return
                }
                fallbackWatch?.markFrameReceived()
                markLaunch('first-frame')
                if(streamType === 'cloud' && stopCloudPlaytime === undefined){
                    stopCloudPlaytime = startCloudPlaytime((startedAt, endedAt) => {
                        Ipc.send('xCloud', 'addCloudPlaytime', { startedAt, endedAt }).catch(() => {})
                    })
                }
                reportLaunch((legacyLaunchEnabled() ? 'legacy ' : '') + (usedEarlyIce ? 'ok early-ice' : 'ok full-ice'))
            },
        )
        const peerStateHandler = () => {
            if(isUnmounting || !peer){
                return
            }
            if(peer.connectionState === 'failed' || peer.connectionState === 'closed'){
                stopCloudPlaytime?.()
                stopCloudPlaytime = undefined
            }
            if(peer.connectionState === 'disconnected' && !streamEndRef.current && !disconnectRequestedRef.current){
                // The network dropped: WebRTC may still recover. Show it once playing, and give up after a while
                // (also during launch, so a drop before the first connect never leaves the loading screen up).
                const wasConnected = peerConnected
                if(wasConnected){
                    setRecovering(true)
                }
                if(recoveryTimerRef.current === undefined){
                    recoveryTimerRef.current = setTimeout(() => {
                        recoveryTimerRef.current = undefined
                        if(isUnmounting){
                            return
                        }
                        console.log('Connection did not recover in time. Ending the stream.')
                        endWith(wasConnected ? 'connectionLost' : 'startFailed')
                        xPlayer.close()
                    }, STREAM_RECOVERY_TIMEOUT_MS)
                }
            } else if(peer.connectionState !== 'disconnected'){
                stopRecovery()
            }
            if(peer.connectionState === 'failed' && !streamEndRef.current && !disconnectRequestedRef.current){
                endWith(peerConnected ? 'connectionLost' : 'startFailed')
                xPlayer.close()
            }
            if(peer.connectionState === 'connected'){
                peerConnected = true
                markLaunch('ice-connected')
            } else if(peer.connectionState === 'failed' && !peerConnected){
                markLaunch('ice-failed')
                if(usedEarlyIce){
                    // Next launches gather fully before sending candidates.
                    recordEarlyIceFailure()
                    logStreamPath('connection failed after early ICE send; using full ICE gathering on the next launches')
                }
                reportLaunch(usedEarlyIce ? 'failed early-ice' : 'failed full-ice')
            }
        }
        peer?.addEventListener?.('connectionstatechange', peerStateHandler)

        let connectionStateHandler: ((event: any) => void) | undefined

        if (shouldArmResolutionFallback(activeResolution, settings.video_enabled, fallbackTriggeredRef.current)) {
            fallbackWatch = startResolutionFallbackWatch({
                hasVideoFrame: async () => {
                    const video = xPlayer._videoComponent?._videoRender ?? document.querySelector<HTMLVideoElement>('#streamComponent video')
                    if (video && video.videoWidth > 0 && video.readyState >= 2) {
                        return true
                    }
                    if (peer && typeof peer.getStats === 'function') {
                        const stats = await peer.getStats()
                        let decoded = false
                        stats.forEach((report: any) => {
                            if (report?.type === 'inbound-rtp' && report?.kind === 'video' && (report.framesDecoded || 0) > 0) {
                                decoded = true
                            }
                        })
                        return decoded
                    }
                    return false
                },
                isConnected: () => peer?.connectionState === 'connected',
                onRequestKeyframe: () => {
                    logStreamPath('1440p black-screen guard: requesting keyframe')
                    xPlayer.getChannelProcessor?.('control')?.requestKeyframeRequest?.()
                },
                onLiveDowngrade: (targetHeight) => {
                    logStreamPath(`1440p black-screen guard: sending live downgrade to ${targetHeight}p`)
                    sendResolutionPreference(xPlayer, targetHeight, true)
                },
                onReconnectAtFallback: (targetHeight) => {
                    if (isUnmounting || fallbackTriggeredRef.current) {
                        return
                    }
                    fallbackTriggeredRef.current = true
                    isUnmounting = true
                    iceSignal.cancelled = true
                    setFallbackNotice(true)
                    logStreamPath(`1440p black-screen guard: reconnecting once at ${targetHeight}p`)
                    if (connectionStateHandler) {
                        xPlayer.getEventBus().removeListener?.('connectionstate', connectionStateHandler)
                    }
                    peer?.removeEventListener?.('connectionstatechange', peerStateHandler)
                    fallbackWatch?.stop()
                    stopPictureWait?.()
                    stopPictureWait = undefined
                    stopStartupAudioProbe?.()
                    stopStartupAudioProbe = undefined
                    stopFrameWatch()
                    if (keepaliveInterval !== undefined) {
                        clearInterval(keepaliveInterval)
                        keepaliveInterval = undefined
                    }
                    if (pathLogInterval !== undefined) {
                        clearInterval(pathLogInterval)
                        pathLogInterval = undefined
                    }
                    if (stopFollowingPicture !== undefined) {
                        stopFollowingPicture()
                        stopFollowingPicture = undefined
                    }
                    clearRecoveryTimer()
                    onDisconnect()
                    xPlayer.close()
                    startingSessionRef.current = false
                    setFallbackResolution(targetHeight)
                    setxPlayer(undefined)
                    setSessionId('')
                },
            })
        }

        markLaunch('offer-start')
        xPlayer.createOffer().then((offer:any) => {
            if(isUnmounting){
                return
            }
            const gatheringStartedAt = Date.now()
            markLaunch('sdp-sent')
            Ipc.send('streaming', 'sendSdp', {
                sessionId: sessionId,
                sdp: offer.sdp,
            }).then((sdpResult:any) => {
                if(isUnmounting){
                    return
                }
                markLaunch('sdp-answered')
                xPlayer.setRemoteOffer(sdpResult.sdp)

                // Send candidates once a usable set exists (full gathering after an early-ICE failure); prefer UDP with TCP fallback
                return waitForIceToSend(peer, () => xPlayer.getIceCandidates(), gatheringStartedAt, allowEarlyIce, iceSignal).then((iceSend) => {
                    if(isUnmounting){
                        return
                    }
                    usedEarlyIce = iceSend.early
                    markLaunch('ice-ready')
                    const { candidates, skippedTcp, usedTcpFallback } = filterIceCandidates(iceSend.candidates)
                    if(skippedTcp > 0){
                        logStreamPath(`skipped ${skippedTcp} tcp candidates so the stream stays on udp`)
                    } else if(usedTcpFallback){
                        logStreamPath(`no udp candidates available; falling back to ${candidates.length} tcp candidates`)
                    }

                    Ipc.send('streaming', 'sendIce', {
                        sessionId: sessionId,
                        ice: candidates,
                    }).then((iceResult:any) => {
                        if(isUnmounting){
                            return
                        }
                        markLaunch('ice-answered')
                        logIceList('remote', iceResult || [])
                        xPlayer.setIceCandidates(iceResult)

                        // All done. Waiting for the event 'connectionstate' to be triggered

                    }).catch((error) => {
                        if(isUnmounting){
                            return
                        }
                        console.log('ICE Exchange error:', error)
                        endWith('startFailed', error)
                        xPlayer.close()
                    })
                })

            }).catch((error) => {
                if(isUnmounting){
                    return
                }
                console.log('SDP Exchange error:', error)
                endWith('startFailed', error)
                xPlayer.close()
            })
        }).catch((error) => {
            if(isUnmounting){
                return
            }
            console.log('CreateOffer error:', error)
            endWith('startFailed', error)
            xPlayer.close()
        })

        connectionStateHandler = (event) => {
            if(isUnmounting){
                return
            }
            console.log('connectionstate changed:', event)

            if(event.state === 'error'){
                // The answer could not be used. Once playing, only the microphone asks for a new one: keep the game.
                if(!peerConnected){
                    endWith('startFailed', event.message)
                    xPlayer.close()
                }
                return
            }

            const connStatus = document.getElementById('component_streamcomponent_connectionstatus')
            if(connStatus !== null){
                if(event.state === 'connected'){
                    markLaunch('connected')
                    connStatus.innerText = t('streamWindow.clientHasBeenDisconnected')
                    const loader = document.getElementById('component_streamcomponent_loader')
                    const readVideo = () => xPlayer._videoComponent?._videoRender ?? document.querySelector<HTMLVideoElement>('#streamComponent video')
                    if(loader !== null && !pictureShown && settings.video_enabled !== false && waitsForChosenPicture(streamType, activeResolution)){
                        // The server restarts the picture to change its resolution: show that as loading, not as a frozen game.
                        loader.className = 'preparing'
                        connStatus.innerText = t('streamWindow.preparingPicture')
                        stopPictureWait?.()
                        const pictureWaitStart = Date.now()
                        stopPictureWait = waitForPictureHeight(readVideo, activeResolution, () => {
                            stopPictureWait = undefined
                            pictureShown = true
                            loader.className = 'hidden'
                            markLaunch('picture-ready')
                            const vid = readVideo()
                            logStreamPath(`picture-ready target=${activeResolution}p actual=${vid?.videoWidth || 0}x${vid?.videoHeight || 0} waited=${Date.now() - pictureWaitStart}ms`)
                        })
                    } else if(loader !== null){
                        loader.className = 'hidden'
                    }

                    // Set audio / Video settings
                    // @TODO: Implement api's in xbox-xcloud-player
                    if(settings.audio_enabled === false && xPlayer._audioComponent?._audioRender){
                        xPlayer._audioComponent._audioRender.muted = true
                    }

                    if(settings.audio_output_device !== '' && xPlayer._audioComponent?._audioRender?.setSinkId){
                        xPlayer._audioComponent._audioRender.setSinkId(settings.audio_output_device).catch((error) => {
                            console.error('Failed to set output device, using system default:', error)
                        })
                    }

                    if(settings.video_enabled === false && xPlayer._videoComponent?._videoRender){
                        xPlayer._videoComponent._videoRender.style.opacity = 0
                    }

                    // Apply low-latency WebRTC receiver hints (jitterBufferTarget=0 / playoutDelayHint=0) and log ICE path
                    applyLowLatencyReceivers(xPlayer._webrtcClient)
                    stopStartupAudioProbe?.()
                    stopStartupAudioProbe = watchStartupAudioJitter(xPlayer._webrtcClient)
                    logSelectedIcePath(xPlayer._webrtcClient).catch(() => {})
                    if(pathLogInterval !== undefined){
                        clearInterval(pathLogInterval)
                    }
                    pathLogInterval = setInterval(() => {
                        applyLowLatencyReceivers(xPlayer._webrtcClient, true)
                        logSelectedIcePath(xPlayer._webrtcClient).catch(() => {})
                    }, 15000)

                    if(streamType === 'home' && stopFollowingPicture === undefined){
                        stopFollowingPicture = followConsolePicture(xPlayer)
                    }

                    // Start keepalive loop
                    if(keepaliveInterval !== undefined){
                        clearInterval(keepaliveInterval)
                    }
                    keepaliveInterval = setInterval(() => {
                        Ipc.send('streaming', 'sendKeepalive', {
                            sessionId: sessionId,
                        }).then((result) => {
                            if(isUnmounting){
                                return
                            }
                            console.log('StartStream keepalive:', result)
                            const disconnectInfo = parseKeepaliveDisconnect(result)
                            if (disconnectInfo.disconnected) {
                                console.warn('StartStream server-initiated disconnect:', disconnectInfo.reason, disconnectInfo.rawReason ?? '')
                                if (keepaliveInterval !== undefined) {
                                    clearInterval(keepaliveInterval)
                                    keepaliveInterval = undefined
                                }
                                endWith(causeFromServerReason(disconnectInfo.reason), disconnectInfo.rawReason)
                                xPlayer.close()
                            }
                        }).catch((error) => {
                            console.error('Failed to send keepalive. Error details:\n'+JSON.stringify(error))
                        })
                    }, 30000) // Send every 30 seconds

                } else if(event.state === 'new'){
                    connStatus.innerText = t('streamWindow.startingConnection')

                } else if(event.state === 'connecting'){
                    connStatus.innerText = t('streamWindow.connectingToConsole')

                } else if(event.state === 'closed') {
                    stopPictureWait?.()
                    stopPictureWait = undefined
                    stopStartupAudioProbe?.()
                    stopStartupAudioProbe = undefined
                    // Client has been disconnected. Clean up timers and end the session on the server before returning home.
                    if(keepaliveInterval !== undefined){
                        clearInterval(keepaliveInterval)
                        keepaliveInterval = undefined
                    }
                    if(pathLogInterval !== undefined){
                        clearInterval(pathLogInterval)
                        pathLogInterval = undefined
                    }
                    if(stopFollowingPicture !== undefined){
                        stopFollowingPicture()
                        stopFollowingPicture = undefined
                    }
                    if(!isUnmounting){
                        const action = actionOnClosed(streamEndRef.current, disconnectRequestedRef.current)
                        if(action === 'leave'){
                            console.log('Client has been disconnected. Returning to prev page.')
                            onDisconnect()
                            window.history.back()
                        } else if(action === 'dialog'){
                            console.log('Stream closed without being asked to. Showing why.')
                            endWith('connectionLost')
                        }
                    }
                }
            }
        }

        xPlayer.getEventBus().on('connectionstate', connectionStateHandler)

        // Modal window
        return () => {
            isUnmounting = true
            iceSignal.cancelled = true
            stopPictureWait?.()
            stopStartupAudioProbe?.()
            stopStartupAudioProbe = undefined
            fallbackWatch?.stop()
            stopFrameWatch()
            peer?.removeEventListener?.('connectionstatechange', peerStateHandler)
            clearRecoveryTimer()
            reportLaunch('aborted')
            xPlayer.getEventBus().removeListener?.('connectionstate', connectionStateHandler)

            if(keepaliveInterval !== undefined){
                clearInterval(keepaliveInterval)
                keepaliveInterval = undefined
            }
            if(pathLogInterval !== undefined){
                clearInterval(pathLogInterval)
                pathLogInterval = undefined
            }
            if(stopFollowingPicture !== undefined){
                stopFollowingPicture()
                stopFollowingPicture = undefined
            }
            clearSystemUiOverlays()
            stopCloudPlaytime?.()

            xPlayer.close()
        }
    }, [xPlayer])

    React.useEffect(() => {
        const driver = (xPlayer as any)?._inputDriver
        if (driver && typeof driver.setVibrationStrength === 'function') {
            driver.setVibrationStrength(settings.controller_vibration_strength)
        }
        if (driver && typeof driver.setMenuComboPreset === 'function') {
            driver.setMenuComboPreset(normalizeMenuShortcutPreset(settings.input_menu_shortcut))
        }
        if (driver && typeof driver.setGyroConfig === 'function') {
            driver.setGyroConfig(sanitizeGyroConfig(settings))
        }
    }, [
        xPlayer,
        settings.controller_vibration_strength,
        settings.input_menu_shortcut,
        settings.input_gyro_mode,
        settings.input_gyro_activation,
        settings.input_gyro_yaw_axis,
        settings.input_gyro_swap_axes,
        settings.input_gyro_sensitivity,
        settings.input_gyro_deadzone,
        settings.input_gyro_anti_deadzone,
        settings.input_gyro_smoothing,
        settings.input_gyro_invert_x,
        settings.input_gyro_invert_y,
        settings.input_gyro_bias_yaw,
        settings.input_gyro_bias_pitch,
        settings.input_gyro_bias_roll,
    ])

    // Live-reactive video enhancement pipeline (Off / RTX VSR / Clarity / CAS / FSR 1.0 + HDR + RTP Frame Pacing + A/B Split)
    React.useEffect(() => {
        if (xPlayer === undefined || typeof document === 'undefined') {
            return
        }

        const mode = normalizeUpscalerMode(settings.video_upscaler, settings.clarity_boost_strength)
        const sharpness = clampSharpness(settings.video_upscaler_sharpness)
        const videoSize = (settings.video_size || 'default') as VideoSizeMode
        const pacingMode = normalizeFramePacingMode(settings.video_frame_pacing)
        const hdrConfig = clampHdrConfig({
            mode: normalizeHdrMode(settings.video_hdr_mode),
            preset: settings.video_hdr_preset as any,
            peakNits: settings.video_hdr_peak_nits,
            highlightBoost: settings.video_hdr_highlight_boost,
            vibrance: settings.video_hdr_vibrance,
            blackCrush: settings.video_hdr_black_crush,
            waylandHdr: settings.video_hdr_wayland,
        })
        const resolvedHdr = resolveActiveHdrMode(hdrConfig.mode, detectHdrDisplay())
        const needsWebGLCanvas = mode === 'cas' || mode === 'fsr1' || hdrConfig.mode !== 'off' || pacingMode !== 'off'
        const externalFrameDriven = pacingMode !== 'off'
        const nativeAlpha = resolvedHdr === 'native'

        const streamHolder = document.getElementById('streamComponent')
        if (!streamHolder) {
            return
        }
        streamHolder.className = 'size_' + videoSize

        let claritySvgElement: SVGSVGElement | undefined
        let enhancerObserver: MutationObserver | undefined

        const cleanupSvg = () => {
            const existingSvg = document.getElementById('xenonstream-clarity-svg')
            if (existingSvg) {
                existingSvg.remove()
            }
            claritySvgElement = undefined
        }

        const applyEnhancement = (): boolean => {
            const videoElement = typeof streamHolder.querySelector === 'function'
                ? (streamHolder.querySelector('video') as HTMLVideoElement | null)
                : null
            if (!videoElement) {
                return false
            }

            if (needsWebGLCanvas) {
                cleanupSvg()
                videoElement.style.filter = ''

                const prevFlags = upscalerContextFlagsRef.current
                const mustRecreate = !upscalerRef.current
                    || !upscalerRef.current.isActive()
                    || prevFlags?.nativeAlpha !== nativeAlpha
                    || prevFlags?.externalFrameDriven !== externalFrameDriven

                const nextConfig = {
                    mode,
                    sharpness,
                    videoSize,
                    hdr: hdrConfig,
                    splitCompare,
                    splitPosition,
                    externalFrameDriven,
                }

                if (mustRecreate) {
                    upscalerRef.current?.destroy()
                    upscalerRef.current = new WebGLVideoUpscaler(streamHolder, videoElement, nextConfig)
                    upscalerContextFlagsRef.current = { nativeAlpha, externalFrameDriven }
                } else {
                    upscalerRef.current.updateConfig(nextConfig)
                }

                if (externalFrameDriven) {
                    if (framePacerRef.current) {
                        framePacerRef.current.setMode(pacingMode)
                    } else {
                        framePacerRef.current = new VideoFramePacer(videoElement, pacingMode, (frame, srcW, srcH) => {
                            upscalerRef.current?.presentExternalFrame(frame, srcW, srcH)
                        })
                    }
                } else if (framePacerRef.current) {
                    framePacerRef.current.destroy()
                    framePacerRef.current = null
                }

                logStreamPath(`video upscaler=${mode} hdr=${hdrConfig.mode} pacing=${pacingMode} sharpness=${sharpness.toFixed(2)}`)
                return true
            }

            // Off / RTX VSR / Clarity -> tear down any WebGL2 canvas & frame pacer
            if (framePacerRef.current) {
                framePacerRef.current.destroy()
                framePacerRef.current = null
            }
            if (upscalerRef.current) {
                upscalerRef.current.destroy()
                upscalerRef.current = null
            }
            upscalerContextFlagsRef.current = null
            videoElement.style.opacity = ''

            if (mode === 'clarity') {
                const sharpenKernel = getClaritySharpenKernel(settings.clarity_boost_strength)
                if (sharpenKernel && typeof document.createElementNS === 'function' && document.body) {
                    cleanupSvg()
                    const svgNS = 'http://www.w3.org/2000/svg'
                    const svg = document.createElementNS(svgNS, 'svg')
                    svg.setAttribute('id', 'xenonstream-clarity-svg')
                    svg.setAttribute('width', '0')
                    svg.setAttribute('height', '0')
                    svg.setAttribute('style', 'position:absolute;width:0;height:0;pointer-events:none;')
                    const filter = document.createElementNS(svgNS, 'filter')
                    filter.setAttribute('id', CLARITY_SVG_FILTER_ID)
                    const convolve = document.createElementNS(svgNS, 'feConvolveMatrix')
                    convolve.setAttribute('order', '3')
                    convolve.setAttribute('kernelMatrix', sharpenKernel)
                    convolve.setAttribute('preserveAlpha', 'true')
                    filter.appendChild(convolve)
                    svg.appendChild(filter)
                    document.body.appendChild(svg)
                    claritySvgElement = svg
                } else {
                    cleanupSvg()
                }
                videoElement.style.filter = getClarityVideoFilter(settings.clarity_boost_strength, claritySvgElement !== undefined)
                logStreamPath(`video upscaler=clarity strength=${Number(settings.clarity_boost_strength || 0).toFixed(2)}`)
                return true
            }

            // 'off' or 'rtx_vsr': pure hardware overlay passthrough (no CSS/SVG filters)
            cleanupSvg()
            videoElement.style.filter = ''
            logStreamPath(`video upscaler=${mode}`)
            return true
        }

        if (!applyEnhancement() && typeof MutationObserver !== 'undefined') {
            enhancerObserver = new MutationObserver(() => {
                if (applyEnhancement()) {
                    enhancerObserver?.disconnect()
                    enhancerObserver = undefined
                }
            })
            enhancerObserver.observe(streamHolder, { childList: true, subtree: true })
        }

        return () => {
            enhancerObserver?.disconnect()
            cleanupSvg()
        }
    }, [
        xPlayer,
        settings.video_upscaler,
        settings.video_upscaler_sharpness,
        settings.clarity_boost_strength,
        settings.video_size,
        settings.video_frame_pacing,
        settings.video_hdr_mode,
        settings.video_hdr_preset,
        settings.video_hdr_peak_nits,
        settings.video_hdr_highlight_boost,
        settings.video_hdr_vibrance,
        settings.video_hdr_black_crush,
        settings.video_hdr_wayland,
        splitCompare,
        splitPosition,
    ])

    React.useEffect(() => {
        return () => {
            if (framePacerRef.current) {
                framePacerRef.current.destroy()
                framePacerRef.current = null
            }
            if (upscalerRef.current) {
                upscalerRef.current.destroy()
                upscalerRef.current = null
            }
            upscalerContextFlagsRef.current = null
        }
    }, [xPlayer])

    function gamepadSend(button){
        console.log('Pressed button:', button)
        const input = xPlayer?.getChannelProcessor('input')
        if (input) {
            pressHomeButton(input)
        }
    }

    /** Ends the stream because of `cause` and shows why. Only the first call counts. */
    function endWith(cause: StreamEndCause, error?: unknown){
        if(streamEndRef.current){
            return
        }
        streamEndRef.current = true
        clearRecoveryTimer()
        setRecovering(false)
        onDisconnect()
        setStreamEnd({ cause, details: formatEndDetails(error) })
    }

    function clearRecoveryTimer(){
        if(recoveryTimerRef.current !== undefined){
            clearTimeout(recoveryTimerRef.current)
            recoveryTimerRef.current = undefined
        }
    }

    /** Starts the same stream again: the page reloads once the old session has been stopped (3 s at most). */
    function retryStream(){
        const reload = () => window.location.reload()
        Promise.race([
            stopStreamRef.current.catch(() => undefined),
            new Promise((resolve) => setTimeout(resolve, 3000)),
        ]).then(reload, reload)
    }

    function onDisconnect(){
        if(sessionId !== '' && !disconnectRequestedRef.current){
            disconnectRequestedRef.current = true
            stopStreamRef.current = Ipc.send('streaming', 'stopStream', {
                sessionId: sessionId,
            }).then((result) => {
                console.log('Stream stopped:', result)
            }).catch((error) => {
                console.log('Failed to stop stream:', error)
            })
        }

        if(streamStateIntervalRef.current !== undefined){
            clearInterval(streamStateIntervalRef.current)
            streamStateIntervalRef.current = undefined
        }
    }

    return (
        <React.Fragment>
            <Head>
                <title>XenonStream - {t('streamWindow.pageTitle')} {router.query.serverid}</title>
            </Head>

            { (xPlayer !== undefined) ? <StreamComponent
                onDisconnect={ () => {
                    onDisconnect()
                }}
                onMenu={ () => {
                    gamepadSend('nexus')
                }}
                xPlayer={ xPlayer }
                splitCompare={ splitCompare }
                splitPosition={ splitPosition }
                onSplitCompareChange={ setSplitCompare }
                onSplitPositionChange={ setSplitPosition }
            ></StreamComponent> : (queueTime > 0) ?<StreamPreload onDisconnect={ () => {
                onDisconnect()
            }} waitingTime={ queueTime } queuePosition={ queuePosition }></StreamPreload> : <StreamPreload onDisconnect={ () => {
                onDisconnect()
            }} queuePosition={ queuePosition }></StreamPreload> }

            { (fallbackNotice && streamEnd === undefined) ? (
                <div
                    role="status"
                    style={{
                        position: 'fixed',
                        top: 16,
                        left: '50%',
                        transform: 'translateX(-50%)',
                        zIndex: 9999,
                        padding: '8px 16px',
                        borderRadius: 8,
                        background: 'rgba(15, 23, 42, 0.9)',
                        border: '1px solid rgba(251, 191, 36, 0.45)',
                        color: '#fef3c7',
                        fontSize: 13,
                        pointerEvents: 'none',
                    }}
                >
                    { t('streamWindow.resolutionFallback1080') }
                </div>
            ) : null }
            { (recovering && streamEnd === undefined) ? <StreamRecoveringBanner /> : null }
            { (streamEnd !== undefined) ? <StreamEndDialog
                cause={ streamEnd.cause }
                details={ streamEnd.details }
                onRetry={ retryStream }
                onLeave={ () => window.history.back() }
            /> : null }
        </React.Fragment>
    )
}

export default Stream
