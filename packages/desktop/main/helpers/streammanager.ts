import i18n from 'i18next'
import Application from '../application'
import xCloudApi, { playResult } from './xcloudapi'
import { acquireStreamPerformance, releaseStreamPerformance } from './streamPerformance'
import { defaultSettings } from '../../renderer/context/userContext.defaults'
import { withTimeout } from './asyncTimeout'
import { addLaunchMark, extractQueueInfo, formatLaunchSummary, isLaunchStuck, LaunchMark, nextStatePollDelayMs, QUEUE_REFRESH_MS, QueueInfo, summarizeLaunch } from '../../shared/streamLaunch'
import { formatEndDetails } from '../../shared/streamEnd'

const DEFAULT_REMOTE_PORT = 9002
// Without an answer the launch would wait for ever
const MSAL_TOKEN_TIMEOUT_MS = 20 * 1000

function sessionStatus(error: unknown): number | undefined {
    const status = (error as { status?: number })?.status
    return typeof status === 'number' ? status : undefined
}

function isFinishedSession(error: unknown): boolean {
    const status = sessionStatus(error)
    return status === 401 || status === 404 || status === 410
}

interface streamSession {
    id: string;
    target: string;
    path: string;
    type: string|'home'|'cloud';
    state?: string;
    waitingTimes?: any;
    playerState: string|'pending'|'started'|'queued'|'failed';
    errorDetails?: {
        code;
        message;
    };
    // Launch timing (epoch ms) for the debug overlay and the stream-path log
    startedAt: number;
    launchMarks: LaunchMark[];
    // Old fixed 1000 ms cadence, for A/B launch measurements
    legacyLaunch?: boolean;
    queue?: QueueInfo;
    waitingTimesAt?: number;
    // What the launch is doing and since when, to notice one that never moves on
    watched?: { state: string, since: number };
}

export type StreamStateListener = (session: streamSession) => void

export default class StreamManager {

    _application:Application

    _sessions = {}
    _monitorTimeouts: Record<string, ReturnType<typeof setTimeout>> = {}
    _stateListener?: StreamStateListener
    
    constructor(application){
        this._application = application
    }

    // Called on every player state change so the renderer does not have to poll for it.
    setStateListener(listener: StreamStateListener | undefined){
        this._stateListener = listener
    }

    notifyState(sessionId: string){
        const session = this.getSession(sessionId)
        if(session === undefined || this._stateListener === undefined){
            return
        }
        try {
            this._stateListener(session)
        } catch (error) {
            this._application.log('StreamManager', 'state listener failed:', error)
        }
    }

    markLaunch(session: streamSession, name: string){
        if(addLaunchMark(session.launchMarks, name, Date.now())){
            this._application.log('StreamManager', 'launch '+session.id+' '+name+' +'+(Date.now() - session.startedAt)+'ms')
        }
    }

    clearMonitorTimeout(sessionId: string): void {
        const timeoutId = this._monitorTimeouts[sessionId]
        if(timeoutId !== undefined){
            clearTimeout(timeoutId)
            delete this._monitorTimeouts[sessionId]
        }
    }

    getApi(type):xCloudApi{
        if(type === 'home'){
            return this._application._xHomeApi
        } else {
            return this._application._xCloudApi
        }
    }

    getSession(sessionId:string):streamSession {
        return this._sessions[sessionId]
    }

    // Port on the public IP that is forwarded to the console. Per-console setting wins over the default.
    getRemotePort(consoleId:string):number {
        const stored = this._application._store.get('settings', defaultSettings) as Partial<typeof defaultSettings>
        const settings = {...defaultSettings, ...stored}

        const isValid = (port:unknown):port is number => Number.isInteger(port) && (port as number) >= 1 && (port as number) <= 65535

        const consolePort = (settings.remote_port_consoles as Record<string, number> | undefined)?.[consoleId]
        if(isValid(consolePort)){
            return consolePort
        }

        return isValid(settings.remote_port) ? settings.remote_port : DEFAULT_REMOTE_PORT
    }

    startStream(type:string|'home'|'cloud', target, resolution?:number, legacyLaunch = false){
        const requestedAt = Date.now()
        if(this.getApi(type) === undefined){
            return Promise.reject(new Error(i18n.t('errors.failedToRetrieveStreamingTokens') + ' ' + type))
        }
        this.getApi(type)._legacyExchangeRetry = legacyLaunch
        return new Promise((resolve, reject) => {
            this.getApi(type).startStream(target, resolution).then((playResult:playResult) => {
            // this._application._xCloudApi.startStream(type, target).then((playResult) => {
                console.log('Streammanager - startStream:', playResult)

                const sessionId = playResult.sessionPath.split('/')[3]

                const streamSession:streamSession = {
                    id: sessionId,
                    target: target,
                    path: playResult.sessionPath,
                    type: type,
                    playerState: 'pending',
                    startedAt: requestedAt,
                    launchMarks: [{ name: 'play-request', at: requestedAt }],
                    legacyLaunch: legacyLaunch,
                }
                this._sessions[sessionId] = streamSession
                this.markLaunch(streamSession, 'session-created')
                this.monitorSession(sessionId)
                acquireStreamPerformance()
                this._application._discord?.setStreamingPresence(type, target)

                resolve(sessionId)
            }).catch((error) => {
                reject(error)
            })
        })
    }

    dropSession(sessionId: string){
        this.clearMonitorTimeout(sessionId)
        delete this._sessions[sessionId]
        if(Object.keys(this._sessions).length === 0){
            releaseStreamPerformance()
            this._application._discord?.setIdlePresence()
        }
    }

    async stopStream(sessionId){
        this.clearMonitorTimeout(sessionId)

        const session = this.getSession(sessionId)
        if(session === undefined){
            this._application.log('StreamManager', 'stopStream('+sessionId+') session is already gone')
            return false
        }

        try {
            const result = await this.getApi(session.type).stopStream(sessionId)
            this.dropSession(sessionId)
            return result
        } catch (error) {
            if(!isFinishedSession(error)){
                throw error
            }
            this._application.log('StreamManager', 'stopStream('+sessionId+') session is already closed (status '+sessionStatus(error)+')')
            this.dropSession(sessionId)
            return false
        }
    }

    sendSdp(sessionId:string, sdp:any){
        return new Promise((resolve, reject) => {
            const session = this.getSession(sessionId)
            if(session === undefined){
                reject('Session not found: '+sessionId)
                return
            }

            this.getApi(session.type).sendSdp(sessionId, sdp).then((result) => {

                resolve(result)
            }).catch((error) => {
                reject(error)
            })
        })
    }

    sendChatSdp(sessionId:string, sdp:any){
        return new Promise((resolve, reject) => {
            const session = this.getSession(sessionId)
            if(session === undefined){
                reject('Session not found: '+sessionId)
                return
            }

            this.getApi(session.type).sendChatSdp(sessionId, sdp).then((result) => {

                resolve(result)
            }).catch((error) => {
                reject(error)
            })
        })
    }

    sendIce(sessionId:string, ice:any){
        return new Promise((resolve, reject) => {
            const session = this.getSession(sessionId)
            if(session === undefined){
                reject('Session not found: '+sessionId)
                return
            }

            const remotePort = this.getRemotePort(session.target)
            this._application.log('StreamManager', 'sendIce('+sessionId+') using remote port:', remotePort)

            this.getApi(session.type).sendIce(sessionId, ice, remotePort).then((result) => {

                resolve(result)
            }).catch((error) => {
                reject(error)
            })
        })
    }

    sendKeepalive(sessionId:string){
        return new Promise((resolve, reject) => {
            const session = this.getSession(sessionId)
            if(session === undefined){
                reject('Session not found: '+sessionId)
                return
            }

            this.getApi(session.type).sendKeepalive(sessionId).then((result) => {
                resolve(result)
            }).catch((error) => {
                reject(error)
            })
        })
    }

    setPlayerState(session: streamSession, playerState: string){
        if(session.playerState === playerState){
            return
        }
        session.playerState = playerState
        if(playerState === 'started'){
            this.markLaunch(session, 'started')
            this._application.log('stream-path', 'launch-timing main '+formatLaunchSummary(summarizeLaunch(session.launchMarks)))
        }
        this.notifyState(session.id)
    }

    failSession(sessionId: string, error: unknown){
        this._application.log('StreamManager', 'MSAL AUTH Error:', error)
        const failedSession = this.getSession(sessionId)
        if(failedSession !== undefined){
            failedSession.errorDetails = {
                code: 'MSALAuthError',
                message: formatEndDetails(error) ?? 'Unknown error',
            }
            this.setPlayerState(failedSession, 'failed')
        }
    }

    // Ends a launch that stays in the same state for too long. Returns true when it did.
    failIfStuck(session: streamSession, state: string): boolean {
        const now = Date.now()
        if(session.watched?.state !== state){
            session.watched = { state, since: now }
            return false
        }
        if(!isLaunchStuck(state, now - session.watched.since)){
            return false
        }
        this._application.log('StreamManager', 'launch '+session.id+' is stuck in '+state+'. Giving up.')
        session.errorDetails = {
            code: 'LaunchTimeout',
            message: state,
        }
        this.setPlayerState(session, 'failed')
        return true
    }

    // Refresh the queue estimate (at most every QUEUE_REFRESH_MS) and push it to the renderer.
    refreshQueue(sessionId: string, stateResult: unknown){
        const session = this.getSession(sessionId)
        if(session === undefined){
            return
        }
        const now = Date.now()
        if(session.waitingTimesAt !== undefined && now - session.waitingTimesAt < QUEUE_REFRESH_MS){
            return
        }
        session.waitingTimesAt = now
        this.getApi(session.type).getWaitingTimes(session.target).then((waitingTimes) => {
            const activeSession = this.getSession(sessionId)
            if(activeSession === undefined || activeSession.playerState === 'started' || activeSession.playerState === 'failed'){
                return
            }
            activeSession.waitingTimes = waitingTimes
            activeSession.queue = extractQueueInfo(waitingTimes, stateResult)
            this._application.log('StreamManager', 'queue '+sessionId+' wait='+activeSession.queue.waitSeconds+'s position='+activeSession.queue.position)
            if(activeSession.playerState === 'queued'){
                this.notifyState(sessionId)
            } else {
                this.setPlayerState(activeSession, 'queued')
            }
        }).catch((err) => {
            this._application.log('StreamManager', 'Error getting waiting times:', err)
        })
    }

    monitorSession(sessionId){
        this.clearMonitorTimeout(sessionId)

        const pendingSession = this.getSession(sessionId)
        const delay = (pendingSession === undefined || pendingSession.legacyLaunch === true)
            ? 1000
            : nextStatePollDelayMs(pendingSession.state, Date.now() - pendingSession.startedAt)

        this._monitorTimeouts[sessionId] = setTimeout(() => {
            delete this._monitorTimeouts[sessionId]

            const session = this.getSession(sessionId)
            if(session === undefined){
                this._application.log('StreamManager', 'monitorSession('+sessionId+') session not found')
                return
            }
            this.getApi(session.type).getStreamState(sessionId).then((result:any) => {
                const currentSession = this.getSession(sessionId)
                if(currentSession === undefined){
                    return
                }

                if(currentSession.state !== result.state){
                    console.log('Streammanager - state:', result)
                    this.markLaunch(currentSession, 'state:'+result.state)
                }
                currentSession.state = result.state

                if(result.state !== 'Provisioned' && result.state !== 'Failed' && this.failIfStuck(currentSession, String(result.state))){
                    return
                }

                if(result.state === 'Provisioned'){
                    this.setPlayerState(currentSession, 'started')

                } else if(result.state === 'Provisioning'){
                    // Lets loop again
                    this.monitorSession(sessionId)

                } else if(result.state === 'ReadyToConnect'){
                    // Do MSAL Auth
                    // @TODO: Refresh token if expired?
                    withTimeout(() => this._application._authentication._msal.getMsalToken(), MSAL_TOKEN_TIMEOUT_MS, 'getMsalToken').then((msalToken) => {
                        const activeSession = this.getSession(sessionId)
                        if(activeSession === undefined){
                            return
                        }
                        this.getApi(activeSession.type).sendMSALAuth(sessionId, msalToken.data.lpt).then(() => {
                            const connectedSession = this.getSession(sessionId)
                            if(connectedSession !== undefined){
                                this.markLaunch(connectedSession, 'msal-sent')
                                this.monitorSession(sessionId)
                            }

                        }).catch((error) => {
                            this.failSession(sessionId, error)
                        })
                    }).catch((error) => {
                        this.failSession(sessionId, error)
                    })

                } else if(result.state === 'WaitingForResources'){
                    // Do Queue logic
                    this.refreshQueue(sessionId, result)
                    this.monitorSession(sessionId)

                } else if(result.state === 'Failed'){
                    currentSession.errorDetails = result.errorDetails
                    this.setPlayerState(currentSession, 'failed')

                } else {
                    // Keep asking: a session that is closing ends in a 404, which drops it and lets the renderer show the notice.
                    console.log('Unknown state:', result)
                    this.monitorSession(sessionId)
                }

            }).catch((error) => {
                console.log('Streammanager - error checking state:', sessionId, error)

                const activeSession = this.getSession(sessionId)
                if(activeSession === undefined){
                    return
                }

                if(error.status === 404){
                    this._application.log('StreamManager', 'Session not found on server. Removing session...')
                    this.dropSession(sessionId)
                } else if(!this.failIfStuck(activeSession, 'error')) {
                    this.monitorSession(sessionId)
                }
            })
        }, delay)
    }

    getActiveSessions(){
        return new Promise((resolve, reject) => {
            this.getApi('cloud').getActiveSessions().then((result) => {

                console.log('Active sessions:', result)
                resolve(result)
            }).catch((error) => {
                reject(error)
            })
        })
    }
}