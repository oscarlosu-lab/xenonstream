import { contextBridge, ipcRenderer } from 'electron'
import pkg from '../package.json'
import type { DeviceLogin } from '../device-login'
import type { NativeGyroPayload, WinSensorBridgeStatus } from './helpers/winSensorBridge'

// Sequential ids: replies are matched by id, so they only need to be unique, not random
let nextRequestId = 0

type PendingRequest = { action: string, resolve: (data: unknown) => void, reject: (error: unknown) => void }

// One reply listener per channel, however many requests are in flight. A listener per request
// tripped Electron's MaxListeners warning when a screen loaded many tiles at once.
const pendingByChannel = new Map<string, Map<number, PendingRequest>>()

function pendingFor(channel: string): Map<number, PendingRequest> {
    let pending = pendingByChannel.get(channel)
    if (!pending) {
        const requests = new Map<number, PendingRequest>()
        pending = requests
        pendingByChannel.set(channel, requests)
        ipcRenderer.on(channel, (_event, args) => {
            const request = args ? requests.get(args.id) : undefined
            if (!request || request.action !== args.action) return
            requests.delete(args.id)
            if (args.error === undefined) request.resolve(args.data)
            else request.reject(args.error)
        })
    }
    return pending
}

export const Preload = {

    getDeviceLogin(): Promise<DeviceLogin | null> {
        return ipcRenderer.invoke('xenonstream:device-login')
    },

    send(channel:string, action:string, data = {}){
        return new Promise((resolve, reject) => {
            const requestId = ++nextRequestId
            pendingFor(channel).set(requestId, { action, resolve, reject })

            ipcRenderer.send(channel, {
                id: requestId,
                action: action,
                data: data,
            })
        })
    },

    on(channel:string, listener): any {

        const wrapEvent = (event, args) => {
            listener(event, args.action, args.data)
        }

        ipcRenderer.on(channel, wrapEvent)

        return wrapEvent
    }, 

    onAction(channel:string, action:string, listener): any {

        const wrapEvent = (event, args) => {
            if(args.action === action){
                listener(event, args.data)
            }
        }

        ipcRenderer.on(channel, wrapEvent)

        return wrapEvent
    },

    removeListener(channel:string, listener){
        ipcRenderer.removeListener(channel, listener)
    },

    openExternal(url:string){
        return ipcRenderer.invoke('xenonstream:open-external', url)
    },

    getVersion(){
        return pkg.version
    },

    isWebUI(){
        return false
    },

    startNativeGyro(): Promise<WinSensorBridgeStatus> {
        return ipcRenderer.invoke('xenonstream:native-gyro-start')
    },

    stopNativeGyro(): Promise<boolean> {
        return ipcRenderer.invoke('xenonstream:native-gyro-stop')
    },

    onNativeGyro(listener: (payload: NativeGyroPayload) => void): () => void {
        const handler = (_event: unknown, payload: NativeGyroPayload) => {
            if (payload) {
                listener(payload)
            }
        }
        ipcRenderer.on('xenonstream:native-gyro', handler)
        return () => {
            ipcRenderer.removeListener('xenonstream:native-gyro', handler)
        }
    },
}

contextBridge.exposeInMainWorld('XenonStream', Preload)
