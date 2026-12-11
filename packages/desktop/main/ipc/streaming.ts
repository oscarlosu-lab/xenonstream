import IpcBase from './base'
import Application from '../application'
import StreamManager from '../helpers/streammanager'
import { appendStreamPathLog } from '../helpers/streamPathFile'

interface startStreamArgs {
    type: string;
    target: string;
    resolution?: number;
    legacyLaunch?: boolean;
}

interface sendSdpArgs {
    sessionId: string;
    sdp: any;
}

interface sendIceArgs {
    sessionId: string;
    ice: any;
}
interface sendKeepaliveArgs {
    sessionId: string;
}
interface stopStreamArgs {
    sessionId: string;
}
interface getPlayerStateArgs {
    sessionId: string;
}

export default class IpcStreaming extends IpcBase {

    _streamManager:StreamManager

    constructor(application:Application){
        super(application)

        this._streamManager = new StreamManager(application)
        // Push state changes to the renderer as they happen (it keeps a slow poll as a fallback)
        this._streamManager.setStateListener((session) => {
            if(!this._application._mainWindow){
                return
            }
            this.send('streaming', { action: 'onPlayerState', id: 0, data: session })
        })
    }

    startStream(args:startStreamArgs){

        if(args.type === 'home'){
            this._application._ipc._channels.consoles._consolesLastUpdate = 0
        } else {
            const title = this._application._ipc._channels.xCloud._titleManager.findTitle(args.target)
            if(title?.hasEntitlement === false){
                const error = new Error('User is not entitled to stream this title')
                error.name = 'NoEntitlement'
                return Promise.reject(error)
            }
            this._application._ipc._channels.xCloud._recentTitlesLastUpdate = 0
        }

        return this._streamManager.startStream(args.type, args.target, args.resolution, args.legacyLaunch === true)
    }

    stopStream(args:stopStreamArgs){
        return this._streamManager.stopStream(args.sessionId)
    }

    sendSdp(args:sendSdpArgs){
        return this._streamManager.sendSdp(args.sessionId, args.sdp)
    }

    sendChatSdp(args:sendSdpArgs){
        return this._streamManager.sendChatSdp(args.sessionId, args.sdp)
    }

    sendIce(args:sendIceArgs){
        return this._streamManager.sendIce(args.sessionId, args.ice)
    }

    sendKeepalive(args:sendKeepaliveArgs){
        return this._streamManager.sendKeepalive(args.sessionId)
    }

    getPlayerState(args:getPlayerStateArgs){
        return new Promise((resolve) => {
            resolve(this._streamManager.getSession(args.sessionId))
        })
    }

    logPath(args:{ message?: string }){
        if(typeof args?.message === 'string' && args.message !== ''){
            this._application.log('stream-path', args.message)
            // Keep the connection path (candidate pair, codec, LAN verdict) in stream-path.log, capped per line
            appendStreamPathLog(args.message.replace(/[\r\n]+/g, ' ').slice(0, 2000))
        }
        return Promise.resolve(true)
    }

    activeSessions(){
        return this._streamManager.getActiveSessions()
    }

}
