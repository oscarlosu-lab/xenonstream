import type { Session } from 'electron'
import { isAllowedGyroHidDevice } from '../../shared/gyroProtocol'

const registeredSessions = new WeakSet<object>()

const ALLOWED_TRUSTED_PERMISSIONS = new Set<string>([
    'sensors',
    'hid',
    'pointerLock',
    'fullscreen',
    'media',
    'audioCapture',
    'clipboard-sanitized-write',
    'clipboard-read-write',
    'keyboardLock',
    'notifications',
])

function isTrustedSensorOrigin(origin: unknown): boolean {
    if (typeof origin !== 'string' || origin === '') {
        return false
    }
    return origin.startsWith('app://')
        || origin.startsWith('http://localhost')
        || origin.startsWith('http://127.0.0.1')
}

export function registerGyroHidPermissions(ses: Session | undefined | null): void {
    if (!ses || typeof ses !== 'object' || registeredSessions.has(ses)) {
        return
    }
    registeredSessions.add(ses)

    if (typeof ses.setDevicePermissionHandler === 'function') {
        ses.setDevicePermissionHandler((details: any) => {
            if (details?.deviceType !== 'hid') {
                return false
            }
            return isAllowedGyroHidDevice(details?.device?.vendorId, details?.device?.productId)
        })
    }

    if (typeof ses.setPermissionCheckHandler === 'function') {
        ses.setPermissionCheckHandler((_webContents: any, permission: string, requestingOrigin: string) => {
            if (ALLOWED_TRUSTED_PERMISSIONS.has(permission)) {
                return isTrustedSensorOrigin(requestingOrigin)
            }
            return false
        })
    }

    if (typeof ses.setPermissionRequestHandler === 'function') {
        ses.setPermissionRequestHandler((webContents: any, permission: string, callback: (granted: boolean) => void) => {
            if (ALLOWED_TRUSTED_PERMISSIONS.has(permission)) {
                const origin = typeof webContents?.getURL === 'function' ? webContents.getURL() : ''
                callback(isTrustedSensorOrigin(origin))
                return
            }
            callback(false)
        })
    }

    if (typeof ses.on === 'function') {
        ses.on('select-hid-device', (event: any, details: any, callback: (deviceId?: string) => void) => {
            event?.preventDefault?.()
            const list = Array.isArray(details?.deviceList) ? details.deviceList : []
            const matched = list.find((d: any) => isAllowedGyroHidDevice(d?.vendorId, d?.productId))
            callback(matched?.deviceId || '')
        })
    }
}
