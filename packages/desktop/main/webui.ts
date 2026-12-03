import Application from './application'
import express from 'express'
import expressWS from 'express-ws'
import expressProxy from 'express-http-proxy'
import rateLimit from 'express-rate-limit'
import path from 'path'
import Ipc from './ipc'
import { defaultSettings } from '../renderer/context/userContext.defaults'
import { getWebUiBindHost, isAllowedWebUiOrigin } from './helpers/webuiSecurity'

export default class WebUI {
    _application:Application
    _express?: ReturnType<typeof express> & { ws?: (path: string, handler: (ws: any) => void) => void }
    _ws:expressWS
    _ipc:Ipc
    _server
    private _originalChannelSend: Record<string, any> = {}
    private _activeSockets: Set<any> = new Set()

    constructor(application:Application){
        this._application = application
        this._application.log('webui', 'Loaded WebUI Plugin')

        const rawSettings = this._application._store.get('settings', defaultSettings) as object
        const settings = {...defaultSettings, ...rawSettings}

        // this._application.log('webui', 'Settings:', settings, rawSettings)

        if(settings.webui_autostart === true){
            this.startServer(settings.webui_port, settings.webui_allow_lan === true)
        } else {
            this._application._store.set('settings', {...settings, webui_enabled: false})
        }
    }

    startServer(port:number = 3000, allowLan:boolean = false){
        this._application.log('webui', 'Starting webserver...')
        this._express = express()
        this._ws = expressWS(this._express)
        this._ipc = this._application._ipc

        const webUiRateLimiter = rateLimit({
            windowMs: 60 * 1000,
            limit: 300,
            standardHeaders: true,
            legacyHeaders: false,
        })
        this._express.use(webUiRateLimiter)

        this._express.get('/', (req, res) => {
            res.redirect('/home')
        })

        this._express.ws('/ipc', (ws, req) => {
            if (!isAllowedWebUiOrigin(req?.headers?.origin, req?.headers?.host, allowLan)) {
                this._application.log('webui:websocket', 'Rejected disallowed WebUI origin:', req?.headers?.origin)
                ws.close(1008, 'Origin not allowed')
                return
            }

            this._activeSockets.add(ws)

            // Websocket ipc hook (wrapped once and broadcast to all active sockets)
            for(const channel in this._ipc._channels){
                if(!(channel in this._originalChannelSend)){
                    this._originalChannelSend[channel] = this._ipc._channels[channel].send

                    this._ipc._channels[channel].send = (ch, args) => {
                        const payload = JSON.stringify({
                            channel: ch,
                            id: args.id,
                            action: args.action,
                            data: args.data,
                        })
                        for (const client of this._activeSockets) {
                            if (client.readyState === 1) {
                                client.send(payload)
                            }
                        }

                        this._application._mainWindow?.webContents?.send(ch, {
                            action: args.action,
                            id: args.id,
                            data: args.data,
                            error: args.error,
                        })
                    }
                }
            }

            ws.on('message', (msg) => {
                let ipcData: any
                try {
                    ipcData = JSON.parse(typeof msg === 'string' ? msg : msg.toString())
                } catch(error) {
                    this._application.log('webui:websocket', 'Invalid JSON message:', error)
                    return
                }
                this._application.log('webui:websocket', 'Received event:', ipcData)

                const channelHandler = this._application._webUI?._ipc?._channels?.[ipcData.channel]
                if(channelHandler !== undefined){
                    channelHandler.onEvent(ipcData.channel, undefined, {
                        action: ipcData.action,
                        id: ipcData.id || 0,
                        data: ipcData.data,
                    })
                }

                // ws.send(msg);
            })

            ws.on('close', () => {
                this._activeSockets.delete(ws)
                if(this._activeSockets.size === 0){
                    this.restoreIpcSend()
                }
            })
        })

        if(this._application._isProduction){
            this._express.use(express.static(path.join(__dirname, '../app/')))

            // Express 5 (path-to-regexp v8) no longer accepts a bare '*' wildcard
            this._express.get('/{*splat}', webUiRateLimiter, (req, res) => {
                // res.send('Hello World!')
                res.sendFile(path.join(__dirname, '../app/', 'home.html'))
            })
        } else {
            this._express.use(expressProxy('localhost', { port: 8888}))
        }


        const bindHost = getWebUiBindHost(allowLan)
        this._server = this._express.listen(port, bindHost, () => {
            this._application.log('webui', `Webserver running on ${bindHost}:${port}`)
            console.log(`Webserver started on ${bindHost}:${port}`)
        })
    }

    private restoreIpcSend(): void {
        if(this._ipc === undefined){
            return
        }
        for(const channel in this._originalChannelSend){
            if(this._ipc._channels[channel] !== undefined){
                this._ipc._channels[channel].send = this._originalChannelSend[channel]
            }
        }
        this._originalChannelSend = {}
    }

    stopServer(){
        this._application.log('webui', 'Stopping webserver...')
        for(const ws of this._activeSockets){
            ws.close?.()
        }
        this._activeSockets.clear()
        this.restoreIpcSend()
        if(this._express){
            this._server?.close()
            delete this._express
        }
    }
}