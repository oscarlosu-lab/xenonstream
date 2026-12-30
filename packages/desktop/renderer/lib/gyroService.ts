import type { GyroWebHidApi, GyroWebHidDevice, GyroWebHidInputReportEvent } from '../@types/webhid'
import {
    convertDeviceMotionRotationRate,
    convertScreenGyroReading,
    convertWinRtGyroReading,
    GyroAngularVelocity,
    GyroDeviceKind,
    GyroGravityVector,
    KNOWN_GYRO_HID_FILTERS,
    matchGyroHidDevice,
    parseHidGyroReport,
} from '../../shared/gyroProtocol'

export type GyroSource = 'webhid' | 'winrt_native' | 'generic_sensor' | 'gamepad_pose' | 'devicemotion' | 'none'

export interface GyroDeviceStatus {
    supported: boolean
    connected: boolean
    source: GyroSource
    deviceName: string
    hz?: number
    rebinds?: number
}

export interface ConsumedGyroSample {
    sample: GyroAngularVelocity
    dtSec: number
    source: GyroSource
}

const RAD_TO_DEG = 180 / Math.PI
const SAMPLE_STALE_MS = 150
const WINRT_SAMPLE_STALE_MS = 250
const FROZEN_BUFFER_MS = 450
const FROZEN_MIN_MAG_DPS = 1.5
const HID_PRIORITY_MS = 250
const WINRT_PRIORITY_MS = 1000
const NATIVE_FALLBACK_MS = 2500
const STATUS_STALE_MS = 2000
const HZ_WINDOW_MS = 1000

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

function hasWinRtBridge(): boolean {
    return typeof window !== 'undefined'
        && typeof window.XenonStream?.onNativeGyro === 'function'
        && typeof window.XenonStream?.startNativeGyro === 'function'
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
        hasWinRtBridge() ||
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
    private nativeGyroUnsub: (() => void) | null = null
    private nativeFallbackTimer: ReturnType<typeof setTimeout> | null = null
    private browserSensorsStarted = false
    private nativeDeviceModel = ''
    private nativeDiagHz = 0
    private nativeRebinds = 0
    private lastWinRtHeartbeatMs = 0
    private winRtSampleTimes: number[] = []
    private sensorSampleTimes: number[] = []
    private motionSampleTimes: number[] = []
    private genericGyro: any = null
    private genericAccel: any = null
    private genericGyroListener: (() => void) | null = null
    private genericAccelListener: (() => void) | null = null
    private genericGyroLastReadingMs = 0
    private latestGravity: GyroGravityVector | undefined = undefined

    private lastMotionRaw: { a: number; b: number; g: number; changedAtMs: number } | null = null

    private latestHidSample: { sample: GyroAngularVelocity; timestampMs: number } | null = null
    private latestWinRtSample: { sample: GyroAngularVelocity; timestampMs: number } | null = null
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

        if (hasWinRtBridge()) {
            try {
                this.nativeGyroUnsub = window.XenonStream.onNativeGyro((payload) => {
                    if (!this.started || !payload) return
                    if (payload.type === 'ready') {
                        this.clearNativeFallbackTimer()
                        this.stopBrowserSensors()
                        this.lastWinRtHeartbeatMs = performance.now()
                        this.nativeDeviceModel = payload.model || ''
                    } else if (payload.type === 'unavailable') {
                        if (payload.reason === 'transient_no_sensor') {
                            return
                        }
                        this.lastWinRtHeartbeatMs = 0
                        this.clearNativeFallbackTimer()
                        this.startBrowserSensors()
                    } else if (payload.type === 'worker_exit') {
                        this.lastWinRtHeartbeatMs = 0
                    } else if (payload.type === 'diag') {
                        if (payload.hz > 0) {
                            this.lastWinRtHeartbeatMs = performance.now()
                        }
                        this.nativeDiagHz = payload.hz
                        this.nativeRebinds = payload.rebinds
                    } else if (payload.type === 'sample') {
                        this.clearNativeFallbackTimer()
                        this.stopBrowserSensors()
                        const nowMs = performance.now()
                        this.lastWinRtHeartbeatMs = nowMs
                        this.winRtSampleTimes.push(nowMs)
                        while (this.winRtSampleTimes.length > 0 && (nowMs - this.winRtSampleTimes[0]) > HZ_WINDOW_MS) {
                            this.winRtSampleTimes.shift()
                        }
                        const gravity: GyroGravityVector | undefined = payload.hasAccel
                            && Number.isFinite(payload.ax)
                            && Number.isFinite(payload.ay)
                            && Number.isFinite(payload.az)
                            ? { x: payload.ax, y: payload.ay, z: payload.az }
                            : undefined
                        if (gravity) {
                            this.latestGravity = gravity
                        }
                        this.latestWinRtSample = {
                            sample: convertWinRtGyroReading(
                                payload.gx,
                                payload.gy,
                                payload.gz,
                                getScreenOrientationAngle(),
                                gravity,
                            ),
                            timestampMs: nowMs,
                        }
                    }
                })
                this.nativeFallbackTimer = setTimeout(() => {
                    this.nativeFallbackTimer = null
                    if (this.started && !this.latestWinRtSample) {
                        this.startBrowserSensors()
                    }
                }, NATIVE_FALLBACK_MS)
                void window.XenonStream.startNativeGyro().then((status) => {
                    if (!this.started) return
                    if (status?.model) {
                        this.nativeDeviceModel = status.model
                    }
                    if (status && status.supported === false) {
                        this.clearNativeFallbackTimer()
                        this.startBrowserSensors()
                    }
                }).catch(() => {
                    if (this.started) {
                        this.clearNativeFallbackTimer()
                        this.startBrowserSensors()
                    }
                })
            } catch {
                // Ignore native bridge errors and fall back to browser sensor APIs
                this.startBrowserSensors()
            }
        } else {
            this.startBrowserSensors()
        }
    }

    private clearNativeFallbackTimer(): void {
        if (this.nativeFallbackTimer !== null) {
            clearTimeout(this.nativeFallbackTimer)
            this.nativeFallbackTimer = null
        }
    }

    private startBrowserSensors(): void {
        if (this.browserSensorsStarted || !this.started) {
            return
        }
        this.browserSensorsStarted = true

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
                        const nowMs = performance.now()
                        this.genericGyroLastReadingMs = nowMs
                        this.sensorSampleTimes.push(nowMs)
                        while (this.sensorSampleTimes.length > 0 && (nowMs - this.sensorSampleTimes[0]) > HZ_WINDOW_MS) {
                            this.sensorSampleTimes.shift()
                        }
                        const sample = convertScreenGyroReading(gyro.x, gyro.y, gyro.z, this.latestGravity)
                        this.latestSensorSample = {
                            sample,
                            timestampMs: nowMs,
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
                const nowMs = performance.now()
                this.motionSampleTimes.push(nowMs)
                while (this.motionSampleTimes.length > 0 && (nowMs - this.motionSampleTimes[0]) > HZ_WINDOW_MS) {
                    this.motionSampleTimes.shift()
                }

                if (
                    !this.lastMotionRaw
                    || this.lastMotionRaw.a !== alpha
                    || this.lastMotionRaw.b !== beta
                    || this.lastMotionRaw.g !== gamma
                ) {
                    this.lastMotionRaw = { a: alpha, b: beta, g: gamma, changedAtMs: nowMs }
                }

                const accel = event?.accelerationIncludingGravity
                const gravity: GyroGravityVector | undefined = accel
                    && Number.isFinite(accel.x)
                    && Number.isFinite(accel.y)
                    && Number.isFinite(accel.z)
                    ? { x: accel.x, y: accel.y, z: accel.z }
                    : this.latestGravity

                // Chromium's DeviceMotionEventPump can leave a stale non-zero shared-memory reading
                // when Windows WinRT stops firing ON_CHANGE updates; zero out stuck readings (>450 ms).
                const mag = Math.hypot(alpha, beta, gamma)
                const isFrozen = mag > FROZEN_MIN_MAG_DPS
                    && this.lastMotionRaw !== null
                    && (nowMs - this.lastMotionRaw.changedAtMs) > FROZEN_BUFFER_MS

                this.latestMotionSample = {
                    sample: convertDeviceMotionRotationRate(
                        isFrozen ? 0 : alpha,
                        isFrozen ? 0 : beta,
                        isFrozen ? 0 : gamma,
                        getScreenOrientationAngle(),
                        true,
                        gravity,
                    ),
                    timestampMs: nowMs,
                }
            }
            window.addEventListener('devicemotion', this.deviceMotionListener)
        }
    }

    private stopBrowserSensors(): void {
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function' && this.deviceMotionListener) {
            window.removeEventListener('devicemotion', this.deviceMotionListener)
        }
        this.deviceMotionListener = null
        this.stopGenericGyro()
        this.stopGenericAccel()
        this.browserSensorsStarted = false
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

        this.clearNativeFallbackTimer()
        if (this.nativeGyroUnsub) {
            try {
                this.nativeGyroUnsub()
            } catch {
                // Ignore cleanup errors
            }
            this.nativeGyroUnsub = null
        }
        if (hasWinRtBridge()) {
            try {
                void window.XenonStream.stopNativeGyro().catch(() => {})
            } catch {
                // Ignore cleanup errors
            }
        }

        this.stopBrowserSensors()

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
        this.latestWinRtSample = null
        this.latestSensorSample = null
        this.latestMotionSample = null
        this.latestGravity = undefined
        this.lastMotionRaw = null
        this.genericGyroLastReadingMs = 0
        this.nativeDeviceModel = ''
        this.nativeDiagHz = 0
        this.nativeRebinds = 0
        this.lastWinRtHeartbeatMs = 0
        this.winRtSampleTimes = []
        this.sensorSampleTimes = []
        this.motionSampleTimes = []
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

        const hidIdle = !this.latestHidSample || (nowMs - this.latestHidSample.timestampMs) > HID_PRIORITY_MS

        if (hidIdle && this.latestWinRtSample && (nowMs - this.latestWinRtSample.timestampMs) <= WINRT_SAMPLE_STALE_MS) {
            this.lastConsumedTimestampMs = nowMs
            return {
                sample: this.latestWinRtSample.sample,
                dtSec,
                source: 'winrt_native',
            }
        }

        const lastWinRtActivityMs = Math.max(this.latestWinRtSample?.timestampMs ?? 0, this.lastWinRtHeartbeatMs)
        const winRtIdle = !this.latestWinRtSample || (nowMs - lastWinRtActivityMs) > WINRT_PRIORITY_MS

        if (hidIdle && winRtIdle && this.latestWinRtSample && !this.browserSensorsStarted && this.started) {
            // Native WinRT stopped sending samples for >1 s: lazily spin up browser sensor fallback.
            this.startBrowserSensors()
        }

        if (hidIdle && winRtIdle) {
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
                            rawDegPerSec: { x: rx, y: ry, z: rz },
                        },
                        dtSec,
                        source: 'gamepad_pose',
                    }
                }
            }
        }

        if (hidIdle && winRtIdle && this.latestSensorSample) {
            const sensorAge = nowMs - this.latestSensorSample.timestampMs
            if (sensorAge <= SAMPLE_STALE_MS) {
                this.lastConsumedTimestampMs = nowMs
                return {
                    sample: this.latestSensorSample.sample,
                    dtSec,
                    source: 'generic_sensor',
                }
            }
            // Keep Generic Sensor active instead of flickering back to a frozen DeviceMotion buffer
            // when ON_CHANGE readings pause briefly; zero out stalled non-zero velocity after 450 ms.
            const genericGyroActive = this.genericGyro !== null
                && (nowMs - this.genericGyroLastReadingMs) <= STATUS_STALE_MS
            if (genericGyroActive) {
                const s = this.latestSensorSample.sample
                const mag = Math.hypot(s.yawDegPerSec, s.pitchDegPerSec, s.rollDegPerSec)
                const stalled = mag > FROZEN_MIN_MAG_DPS && sensorAge > FROZEN_BUFFER_MS
                this.lastConsumedTimestampMs = nowMs
                return {
                    sample: stalled
                        ? {
                            yawDegPerSec: 0,
                            pitchDegPerSec: 0,
                            rollDegPerSec: 0,
                            gravity: this.latestGravity ?? s.gravity,
                            rawDegPerSec: { x: 0, y: 0, z: 0 },
                        }
                        : s,
                    dtSec,
                    source: 'generic_sensor',
                }
            }
        }

        if (hidIdle && winRtIdle && this.latestMotionSample && (nowMs - this.latestMotionSample.timestampMs) <= SAMPLE_STALE_MS) {
            const motionAge = this.lastMotionRaw ? (nowMs - this.lastMotionRaw.changedAtMs) : 0
            const s = this.latestMotionSample.sample
            const mag = Math.hypot(s.yawDegPerSec, s.pitchDegPerSec, s.rollDegPerSec)
            const frozen = mag > FROZEN_MIN_MAG_DPS && motionAge > FROZEN_BUFFER_MS
            this.lastConsumedTimestampMs = nowMs
            return {
                sample: frozen
                    ? {
                        yawDegPerSec: 0,
                        pitchDegPerSec: 0,
                        rollDegPerSec: 0,
                        gravity: this.latestGravity ?? s.gravity,
                        rawDegPerSec: { x: 0, y: 0, z: 0 },
                    }
                    : s,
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
        const pruneHz = (times: number[]): number => {
            while (times.length > 0 && (nowMs - times[0]) > HZ_WINDOW_MS) {
                times.shift()
            }
            return times.length
        }
        const lastWinRtActivityMs = Math.max(this.latestWinRtSample?.timestampMs ?? 0, this.lastWinRtHeartbeatMs)
        if (this.latestWinRtSample && (nowMs - lastWinRtActivityMs) <= WINRT_PRIORITY_MS) {
            const measuredHz = pruneHz(this.winRtSampleTimes)
            return {
                supported: true,
                connected: true,
                source: 'winrt_native',
                deviceName: this.nativeDeviceModel
                    ? `Windows Native (${this.nativeDeviceModel})`
                    : 'Windows Native (WinRT)',
                hz: measuredHz > 0 ? measuredHz : this.nativeDiagHz,
                rebinds: this.nativeRebinds,
            }
        }
        if (this.latestSensorSample && (nowMs - this.latestSensorSample.timestampMs) <= STATUS_STALE_MS) {
            return {
                supported: true,
                connected: true,
                source: 'generic_sensor',
                deviceName: 'Generic Sensor Gyroscope',
                hz: pruneHz(this.sensorSampleTimes),
            }
        }
        if (this.latestMotionSample && (nowMs - this.latestMotionSample.timestampMs) <= STATUS_STALE_MS) {
            return {
                supported: true,
                connected: true,
                source: 'devicemotion',
                deviceName: 'DeviceMotion Gyroscope',
                hz: pruneHz(this.motionSampleTimes),
            }
        }
        return {
            supported: Boolean(
                hid ||
                hasWinRtBridge() ||
                hasGenericSensorSupport() ||
                (typeof window !== 'undefined' && 'DeviceMotionEvent' in window),
            ),
            connected: false,
            source: 'none',
            deviceName: '',
        }
    }
}
