import type { Session } from 'electron'
import { isAllowedGyroHidDevice } from '../../shared/gyroProtocol'

const registeredSessions = new WeakSet<object>()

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

    if (typeof ses.on === 'function') {
        ses.on('select-hid-device', (event: any, details: any, callback: (deviceId?: string) => void) => {
            event?.preventDefault?.()
            const list = Array.isArray(details?.deviceList) ? details.deviceList : []
            const matched = list.find((d: any) => isAllowedGyroHidDevice(d?.vendorId, d?.productId))
            callback(matched?.deviceId || '')
        })
    }
}
