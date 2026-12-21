import type { GyroWebHidApi, GyroWebHidDevice, GyroWebHidInputReportEvent } from '../@types/webhid'
import {
    convertDeviceMotionRotationRate,
    convertScreenGyroReading,
    GyroAngularVelocity,
    GyroDeviceKind,
    GyroGravityVector,
    KNOWN_GYRO_HID_FILTERS,
    matchGyroHidDevice,
    parseHidGyroReport,
} from '../../shared/gyroProtocol'

export type GyroSource = 'webhid' | 'generic_sensor' | 'gamepad_pose' | 'devicemotion' | 'none'

export interface GyroDeviceStatus {
    supported: boolean
    connected: boolean
    source: GyroSource
    deviceName: string
}

export interface ConsumedGyroSample {
    sample: GyroAngularVelocity
    dtSec: number
    source: GyroSource
}

const RAD_TO_DEG = 180 / Math.PI
const SAMPLE_STALE_MS = 150
const HID_PRIORITY_MS = 250
const STATUS_STALE_MS = 2000

function getScreenOrientationAngle(): number {
    if (typeof window === 'undefined') {
        return 0
    }
    const angle = (window.screen as unknown as { orientation?: { angle?: number } })?.orientation?.angle
    return typeof angle === 'number' && Number.isFinite(angle) ? angle : 0
}

function hasGenericSensorSupport(): boolean {
    return typeof window !== 'undefined' && typeof (window as unknown as { Gyroscope?: unknown }).Gyroscope === 'function'
}

function getHidApi(): GyroWebHidApi | undefined {
    if (typeof navigator === 'undefined') {
        return undefined
    }
    const nav = navigator as unknown as { hid?: GyroWebHidApi }
    return nav.hid
}

async function initHidDeviceProtocol(device: GyroWebHidDevice, kind: GyroDeviceKind): Promise<void> {
    try {
        if (kind === 'dualsense' && typeof device.receiveFeatureReport === 'function') {
            await device.receiveFeatureReport(0x05)
        } else if (kind === 'dualshock4' && typeof device.receiveFeatureReport === 'function') {
            await device.receiveFeatureReport(0x02)
        } else if (kind === 'switch_pro' && typeof device.sendReport === 'function') {
            // Enable IMU (subcommand 0x40 = 0x01) & set Standard Full report mode (0x03 = 0x30)
            const imuPacket = new Uint8Array(48)
            imuPacket[9] = 0x40
            imuPacket[10] = 0x01
            await device.sendReport(0x01, imuPacket)

            const modePacket = new Uint8Array(48)
            modePacket[9] = 0x03
            modePacket[10] = 0x30
            await device.sendReport(0x01, modePacket)
        }
    } catch {
        // Best-effort protocol unlock; OS/Steam Input may already expose full reports
    }
}

export async function getGyroHidStatus(): Promise<GyroDeviceStatus> {
    const hid = getHidApi()
    const supported = Boolean(
        hid ||
        hasGenericSensorSupport() ||
        (typeof window !== 'undefined' && 'DeviceMotionEvent' in window),
    )
    if (hid && typeof hid.getDevices === 'function') {
        try {
            const devices = await hid.getDevices()
            for (let i = 0; i < devices.length; i++) {
                const dev = devices[i]
                const spec = matchGyroHidDevice(dev.vendorId, dev.productId)
                if (spec) {
                    return {
                        supported: true,
                        connected: true,
                        source: 'webhid',
                        deviceName: dev.productName || spec.name,
                    }
                }
            }
        } catch {
            // Ignore HID query failures
        }
    }
    return {
        supported,
        connected: false,
        source: 'none',
        deviceName: '',
    }
}

export async function requestGyroHidController(): Promise<GyroDeviceStatus> {
    const hid = getHidApi()
    if (!hid || typeof hid.requestDevice !== 'function') {
        return getGyroHidStatus()
    }
    try {
        const selected = await hid.requestDevice({ filters: KNOWN_GYRO_HID_FILTERS })
        if (Array.isArray(selected)) {
            for (let i = 0; i < selected.length; i++) {
                const dev = selected[i]
                const spec = matchGyroHidDevice(dev.vendorId, dev.productId)
                if (spec) {
                    return {
                        supported: true,
                        connected: true,
                        source: 'webhid',
                        deviceName: dev.productName || spec.name,
                    }
                }
            }
        }
    } catch {
        // User cancelled or HID request blocked
    }
    return getGyroHidStatus()
}

export class GyroInputService {
    private started = false
    private openedDevices: Array<{
        device: GyroWebHidDevice
        kind: GyroDeviceKind
        name: string
        listener: (event: GyroWebHidInputReportEvent) => void
    }> = []

    private hidConnectListener: ((event: any) => void) | null = null
    private hidDisconnectListener: ((event: any) => void) | null = null
    private deviceMotionListener: ((event: any) => void) | null = null
    private genericGyro: any = null
    private genericAccel: any = null
    private genericGyroListener: (() => void) | null = null
    private genericAccelListener: (() => void) | null = null
    private latestGravity: GyroGravityVector | undefined = undefined

    private latestHidSample: { sample: GyroAngularVelocity; timestampMs: number } | null = null
    private latestSensorSample: { sample: GyroAngularVelocity; timestampMs: number } | null = null
    private latestMotionSample: { sample: GyroAngularVelocity; timestampMs: number } | null = null
    private lastConsumedTimestampMs = 0

    start(): void {
        if (this.started) {
            return
        }
        this.started = true

        const hid = getHidApi()
        if (hid) {
            if (typeof hid.getDevices === 'function') {
                void hid.getDevices().then((devices) => {
                    if (!this.started || !Array.isArray(devices)) return
                    for (let i = 0; i < devices.length; i++) {
                        void this.attachHidDevice(devices[i])
                    }
                }).catch(() => {})
            }

            if (typeof hid.addEventListener === 'function') {
                this.hidConnectListener = (event: any) => {
                    if (this.started && event?.device) {
                        void this.attachHidDevice(event.device)
                    }
                }
                this.hidDisconnectListener = (event: any) => {
                    if (event?.device) {
                        this.detachHidDevice(event.device)
                    }
                }
                hid.addEventListener('connect', this.hidConnectListener)
                hid.addEventListener('disconnect', this.hidDisconnectListener)
            }
        }

        if (typeof window !== 'undefined') {
            const win = window as unknown as {
                Gyroscope?: new (opts?: { frequency?: number; referenceFrame?: string }) => any
                Accelerometer?: new (opts?: { frequency?: number; referenceFrame?: string }) => any
            }
            if (typeof win.Accelerometer === 'function') {
                try {
                    const accel = new win.Accelerometer({ frequency: 60, referenceFrame: 'screen' })
                    const onAccelReading = () => {
                        const x = accel.x
                        const y = accel.y
                        const z = accel.z
                        if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
                            this.latestGravity = { x, y, z }
                        }
                    }
                    accel.addEventListener?.('reading', onAccelReading)
                    accel.addEventListener?.('error', () => {
                        this.stopGenericAccel()
                    })
                    accel.start?.()
                    this.genericAccel = accel
                    this.genericAccelListener = onAccelReading
                } catch {
                    // Best-effort gravity reference for Player Space
                }
            }
            if (typeof win.Gyroscope === 'function') {
                try {
                    const gyro = new win.Gyroscope({ frequency: 60, referenceFrame: 'screen' })
                    const onGyroReading = () => {
                        const sample = convertScreenGyroReading(gyro.x, gyro.y, gyro.z, this.latestGravity)
                        this.latestSensorSample = {
                            sample,
                            timestampMs: performance.now(),
                        }
                    }
                    gyro.addEventListener?.('reading', onGyroReading)
                    gyro.addEventListener?.('error', () => {
                        this.stopGenericGyro()
                    })
                    gyro.start?.()
                    this.genericGyro = gyro
                    this.genericGyroListener = onGyroReading
                } catch {
                    // Fall back to DeviceMotion if Generic Sensor API is unavailable or denied
                }
            }
        }

        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            this.deviceMotionListener = (event: any) => {
                const rate = event?.rotationRate
                if (!rate) return
                const alpha = typeof rate.alpha === 'number' && Number.isFinite(rate.alpha) ? rate.alpha : 0
                const beta = typeof rate.beta === 'number' && Number.isFinite(rate.beta) ? rate.beta : 0
                const gamma = typeof rate.gamma === 'number' && Number.isFinite(rate.gamma) ? rate.gamma : 0
                const accel = event?.accelerationIncludingGravity
                const gravity: GyroGravityVector | undefined = accel
                    && Number.isFinite(accel.x)
                    && Number.isFinite(accel.y)
                    && Number.isFinite(accel.z)
                    ? { x: accel.x, y: accel.y, z: accel.z }
                    : this.latestGravity
                this.latestMotionSample = {
                    sample: convertDeviceMotionRotationRate(
                        alpha,
                        beta,
                        gamma,
                        getScreenOrientationAngle(),
                        true,
                        gravity,
                    ),
                    timestampMs: performance.now(),
                }
            }
            window.addEventListener('devicemotion', this.deviceMotionListener)
        }
    }

    private stopGenericGyro(): void {
        if (this.genericGyro) {
            try {
                if (this.genericGyroListener) {
                    this.genericGyro.removeEventListener?.('reading', this.genericGyroListener)
                }
                this.genericGyro.stop?.()
            } catch {
                // Ignore cleanup errors
            }
        }
        this.genericGyro = null
        this.genericGyroListener = null
    }

    private stopGenericAccel(): void {
        if (this.genericAccel) {
            try {
                if (this.genericAccelListener) {
                    this.genericAccel.removeEventListener?.('reading', this.genericAccelListener)
                }
                this.genericAccel.stop?.()
            } catch {
                // Ignore cleanup errors
            }
        }
        this.genericAccel = null
        this.genericAccelListener = null
    }

    stop(): void {
        if (!this.started) {
            return
        }
        this.started = false

        const hid = getHidApi()
        if (hid && typeof hid.removeEventListener === 'function') {
            if (this.hidConnectListener) {
                hid.removeEventListener('connect', this.hidConnectListener)
            }
            if (this.hidDisconnectListener) {
                hid.removeEventListener('disconnect', this.hidDisconnectListener)
            }
        }
        this.hidConnectListener = null
        this.hidDisconnectListener = null

        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function' && this.deviceMotionListener) {
            window.removeEventListener('devicemotion', this.deviceMotionListener)
        }
        this.deviceMotionListener = null
        this.stopGenericGyro()
        this.stopGenericAccel()

        const devices = this.openedDevices.slice()
        this.openedDevices = []
        for (let i = 0; i < devices.length; i++) {
            const entry = devices[i]
            try {
                entry.device.removeEventListener('inputreport', entry.listener)
                if (entry.device.opened && typeof entry.device.close === 'function') {
                    void entry.device.close().catch(() => {})
                }
            } catch {
                // Ignore cleanup errors
            }
        }

        this.latestHidSample = null
        this.latestSensorSample = null
        this.latestMotionSample = null
        this.latestGravity = undefined
        this.lastConsumedTimestampMs = 0
    }

    private async attachHidDevice(device: GyroWebHidDevice): Promise<void> {
        const spec = matchGyroHidDevice(device.vendorId, device.productId)
        if (!spec || !this.started) {
            return
        }
        for (let i = 0; i < this.openedDevices.length; i++) {
            if (this.openedDevices[i].device === device) {
                return
            }
        }

        try {
            if (!device.opened && typeof device.open === 'function') {
                await device.open()
            }
            if (!this.started) {
                if (device.opened && typeof device.close === 'function') {
                    await device.close().catch(() => {})
                }
                return
            }
            await initHidDeviceProtocol(device, spec.kind)
            const listener = (event: GyroWebHidInputReportEvent) => {
                const parsed = parseHidGyroReport(spec.kind, event.reportId, event.data)
                if (parsed) {
                    this.latestHidSample = {
                        sample: parsed,
                        timestampMs: performance.now(),
                    }
                }
            }
            device.addEventListener('inputreport', listener)
            this.openedDevices.push({
                device,
                kind: spec.kind,
                name: device.productName || spec.name,
                listener,
            })
        } catch {
            // Device may be exclusively grabbed by Steam Input / OS driver; fall back gracefully
        }
    }

    private detachHidDevice(device: GyroWebHidDevice): void {
        const remaining: typeof this.openedDevices = []
        for (let i = 0; i < this.openedDevices.length; i++) {
            const entry = this.openedDevices[i]
            if (entry.device === device) {
                try {
                    entry.device.removeEventListener('inputreport', entry.listener)
                } catch {
                    // Ignore
                }
            } else {
                remaining.push(entry)
            }
        }
        this.openedDevices = remaining
    }

    consumeSample(
        gamepads: readonly (Gamepad | null | undefined)[],
        nowMs: number,
    ): ConsumedGyroSample | null {
        const dtSec = this.lastConsumedTimestampMs > 0
            ? Math.max(0.001, Math.min(0.1, (nowMs - this.lastConsumedTimestampMs) / 1000))
            : 1 / 60

        if (this.latestHidSample && (nowMs - this.latestHidSample.timestampMs) <= SAMPLE_STALE_MS) {
            this.lastConsumedTimestampMs = nowMs
            return {
                sample: this.latestHidSample.sample,
                dtSec,
                source: 'webhid',
            }
        }

        for (let i = 0; i < gamepads.length; i++) {
            const gp = gamepads[i] as (Gamepad & { pose?: { angularVelocity?: Float32Array | number[] } }) | null | undefined
            const vel = gp?.connected ? gp.pose?.angularVelocity : undefined
            if (vel && vel.length >= 3) {
                const rx = Number.isFinite(vel[0]) ? vel[0] * RAD_TO_DEG : 0
                const ry = Number.isFinite(vel[1]) ? vel[1] * RAD_TO_DEG : 0
                const rz = Number.isFinite(vel[2]) ? vel[2] * RAD_TO_DEG : 0
                this.lastConsumedTimestampMs = nowMs
                return {
                    sample: {
                        yawDegPerSec: -ry,
                        pitchDegPerSec: -rx,
                        rollDegPerSec: rz,
                    },
                    dtSec,
                    source: 'gamepad_pose',
                }
            }
        }

        const hidIdle = !this.latestHidSample || (nowMs - this.latestHidSample.timestampMs) > HID_PRIORITY_MS
        if (hidIdle && this.latestSensorSample && (nowMs - this.latestSensorSample.timestampMs) <= SAMPLE_STALE_MS) {
            this.lastConsumedTimestampMs = nowMs
            return {
                sample: this.latestSensorSample.sample,
                dtSec,
                source: 'generic_sensor',
            }
        }
        if (hidIdle && this.latestMotionSample && (nowMs - this.latestMotionSample.timestampMs) <= SAMPLE_STALE_MS) {
            this.lastConsumedTimestampMs = nowMs
            return {
                sample: this.latestMotionSample.sample,
                dtSec,
                source: 'devicemotion',
            }
        }

        return null
    }

    getStatus(): GyroDeviceStatus {
        const hid = getHidApi()
        const nowMs = typeof performance !== 'undefined' ? performance.now() : 0
        if (this.openedDevices.length > 0) {
            return {
                supported: true,
                connected: true,
                source: 'webhid',
                deviceName: this.openedDevices[0].name,
            }
        }
        if (this.latestSensorSample && (nowMs - this.latestSensorSample.timestampMs) <= STATUS_STALE_MS) {
            return {
                supported: true,
                connected: true,
                source: 'generic_sensor',
                deviceName: 'Generic Sensor Gyroscope',
            }
        }
        if (this.latestMotionSample && (nowMs - this.latestMotionSample.timestampMs) <= STATUS_STALE_MS) {
            return {
                supported: true,
                connected: true,
                source: 'devicemotion',
                deviceName: 'DeviceMotion Gyroscope',
            }
        }
        return {
            supported: Boolean(
                hid ||
                hasGenericSensorSupport() ||
                (typeof window !== 'undefined' && 'DeviceMotionEvent' in window),
            ),
            connected: false,
            source: 'none',
            deviceName: '',
        }
    }
}
