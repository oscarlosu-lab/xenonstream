export type GyroDeviceKind = 'dualsense' | 'dualshock4' | 'steam_deck' | 'switch_pro'

export interface GyroHidDeviceSpec {
    vendorId: number
    productId: number
    kind: GyroDeviceKind
    name: string
}

export interface GyroGravityVector {
    x: number
    y: number
    z: number
}

export interface GyroAngularVelocity {
    yawDegPerSec: number
    pitchDegPerSec: number
    rollDegPerSec: number
    gravity?: GyroGravityVector
    rawDegPerSec?: { x: number; y: number; z: number }
}

const RAD_TO_DEG = 180 / Math.PI
const neg = (v: number): number => (v === 0 ? 0 : -v)

function sanitizeGravity(gravity?: GyroGravityVector): GyroGravityVector | undefined {
    if (!gravity) {
        return undefined
    }
    const { x, y, z } = gravity
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        return undefined
    }
    return { x, y, z }
}

function normalizeScreenAngle(angleDeg: number): 0 | 90 | 180 | 270 {
    if (!Number.isFinite(angleDeg)) {
        return 0
    }
    const norm = ((Math.round(angleDeg / 90) * 90) % 360 + 360) % 360
    if (norm === 90 || norm === 180 || norm === 270) {
        return norm
    }
    return 0
}

function rotateXYForScreen(x: number, y: number, screenAngleDeg: number): [number, number] {
    // Matches Chromium's SensorReadingRemapper::RemapSensorReadingXYZ:
    // x' = x * cos(angle) - y * sin(angle), y' = x * sin(angle) + y * cos(angle)
    switch (normalizeScreenAngle(screenAngleDeg)) {
        case 90:
            return [-y, x]
        case 180:
            return [-x, -y]
        case 270:
            return [y, -x]
        default:
            return [x, y]
    }
}

export function convertScreenGyroReading(
    gxRadPerSec: number,
    gyRadPerSec: number,
    gzRadPerSec: number,
    gravity?: GyroGravityVector,
): GyroAngularVelocity {
    const rx = Number.isFinite(gxRadPerSec) ? gxRadPerSec : 0
    const ry = Number.isFinite(gyRadPerSec) ? gyRadPerSec : 0
    const rz = Number.isFinite(gzRadPerSec) ? gzRadPerSec : 0
    const degX = rx * RAD_TO_DEG
    const degY = ry * RAD_TO_DEG
    const degZ = rz * RAD_TO_DEG
    return {
        yawDegPerSec: neg(degY),
        pitchDegPerSec: neg(degX),
        rollDegPerSec: neg(degZ),
        gravity: sanitizeGravity(gravity),
        rawDegPerSec: { x: degX, y: degY, z: degZ },
    }
}

export function convertWinRtGyroReading(
    gxDegPerSec: number,
    gyDegPerSec: number,
    gzDegPerSec: number,
    screenAngleDeg = 0,
    gravity?: GyroGravityVector,
): GyroAngularVelocity {
    const gx = Number.isFinite(gxDegPerSec) ? gxDegPerSec : 0
    const gy = Number.isFinite(gyDegPerSec) ? gyDegPerSec : 0
    const gz = Number.isFinite(gzDegPerSec) ? gzDegPerSec : 0
    const [sx, sy] = rotateXYForScreen(gx, gy, screenAngleDeg)
    const cleanGravity = sanitizeGravity(gravity)
    let rotatedGravity: GyroGravityVector | undefined
    if (cleanGravity) {
        const [ax, ay] = rotateXYForScreen(cleanGravity.x, cleanGravity.y, screenAngleDeg)
        rotatedGravity = { x: ax, y: ay, z: cleanGravity.z }
    }
    return {
        yawDegPerSec: neg(sy),
        pitchDegPerSec: neg(sx),
        rollDegPerSec: neg(gz),
        gravity: rotatedGravity,
        rawDegPerSec: { x: gx, y: gy, z: gz },
    }
}

export function convertDeviceMotionRotationRate(
    alpha: number,
    beta: number,
    gamma: number,
    screenAngleDeg = 0,
    blinkOrder = true,
    gravity?: GyroGravityVector,
): GyroAngularVelocity {
    const a = Number.isFinite(alpha) ? alpha : 0
    const b = Number.isFinite(beta) ? beta : 0
    const g = Number.isFinite(gamma) ? gamma : 0
    const rawX = blinkOrder ? a : b
    const rawY = blinkOrder ? b : g
    const rawZ = blinkOrder ? g : a
    const [sx, sy] = rotateXYForScreen(rawX, rawY, screenAngleDeg)
    const cleanGravity = sanitizeGravity(gravity)
    let rotatedGravity: GyroGravityVector | undefined
    if (cleanGravity) {
        const [gx, gy] = rotateXYForScreen(cleanGravity.x, cleanGravity.y, screenAngleDeg)
        rotatedGravity = { x: gx, y: gy, z: cleanGravity.z }
    }
    return {
        yawDegPerSec: neg(sy),
        pitchDegPerSec: neg(sx),
        rollDegPerSec: neg(rawZ),
        gravity: rotatedGravity,
        rawDegPerSec: { x: rawX, y: rawY, z: rawZ },
    }
}

export const KNOWN_GYRO_HID_DEVICES: readonly GyroHidDeviceSpec[] = [
    { vendorId: 0x054c, productId: 0x0ce6, kind: 'dualsense', name: 'Sony DualSense' },
    { vendorId: 0x054c, productId: 0x0df2, kind: 'dualsense', name: 'Sony DualSense Edge' },
    { vendorId: 0x054c, productId: 0x05c4, kind: 'dualshock4', name: 'Sony DualShock 4 (v1)' },
    { vendorId: 0x054c, productId: 0x09cc, kind: 'dualshock4', name: 'Sony DualShock 4 (v2)' },
    { vendorId: 0x054c, productId: 0x0ba0, kind: 'dualshock4', name: 'Sony DualShock 4 Wireless Adapter' },
    { vendorId: 0x28de, productId: 0x1205, kind: 'steam_deck', name: 'Steam Deck Controller (Neptune)' },
    { vendorId: 0x28de, productId: 0x1142, kind: 'steam_deck', name: 'Valve Steam Controller (Wireless)' },
    { vendorId: 0x28de, productId: 0x1102, kind: 'steam_deck', name: 'Valve Steam Controller (Wired)' },
    { vendorId: 0x057e, productId: 0x2009, kind: 'switch_pro', name: 'Nintendo Switch Pro Controller' },
    { vendorId: 0x057e, productId: 0x2006, kind: 'switch_pro', name: 'Nintendo Switch Joy-Con (L)' },
    { vendorId: 0x057e, productId: 0x2007, kind: 'switch_pro', name: 'Nintendo Switch Joy-Con (R)' },
]

export const KNOWN_GYRO_HID_FILTERS: ReadonlyArray<{ vendorId: number; productId: number }> =
    KNOWN_GYRO_HID_DEVICES.map((d) => ({ vendorId: d.vendorId, productId: d.productId }))

export function matchGyroHidDevice(vendorId: unknown, productId: unknown): GyroHidDeviceSpec | undefined {
    if (typeof vendorId !== 'number' || typeof productId !== 'number') {
        return undefined
    }
    for (let i = 0; i < KNOWN_GYRO_HID_DEVICES.length; i++) {
        const spec = KNOWN_GYRO_HID_DEVICES[i]
        if (spec.vendorId === vendorId && spec.productId === productId) {
            return spec
        }
    }
    return undefined
}

export function isAllowedGyroHidDevice(vendorId: unknown, productId: unknown): boolean {
    return matchGyroHidDevice(vendorId, productId) !== undefined
}

const SONY_GYRO_SCALE = 2000 / 32768
const STEAM_GYRO_SCALE = 2000 / 32768
const SWITCH_GYRO_SCALE = 0.07

export function parseHidGyroReport(
    kind: GyroDeviceKind,
    reportId: number,
    data: DataView,
): GyroAngularVelocity | null {
    if (!data || data.byteLength <= 0) {
        return null
    }

    if (kind === 'dualsense') {
        if (reportId === 0x01 && data.byteLength >= 21) {
            const pitch = data.getInt16(15, true) * SONY_GYRO_SCALE
            const yaw = data.getInt16(17, true) * SONY_GYRO_SCALE
            const roll = data.getInt16(19, true) * SONY_GYRO_SCALE
            return { yawDegPerSec: -yaw, pitchDegPerSec: -pitch, rollDegPerSec: roll }
        }
        if (reportId === 0x31 && data.byteLength >= 22) {
            const pitch = data.getInt16(16, true) * SONY_GYRO_SCALE
            const yaw = data.getInt16(18, true) * SONY_GYRO_SCALE
            const roll = data.getInt16(20, true) * SONY_GYRO_SCALE
            return { yawDegPerSec: -yaw, pitchDegPerSec: -pitch, rollDegPerSec: roll }
        }
        return null
    }

    if (kind === 'dualshock4') {
        if (reportId === 0x01 && data.byteLength >= 18) {
            const pitch = data.getInt16(12, true) * SONY_GYRO_SCALE
            const yaw = data.getInt16(14, true) * SONY_GYRO_SCALE
            const roll = data.getInt16(16, true) * SONY_GYRO_SCALE
            return { yawDegPerSec: -yaw, pitchDegPerSec: -pitch, rollDegPerSec: roll }
        }
        if (reportId === 0x11 && data.byteLength >= 20) {
            const pitch = data.getInt16(14, true) * SONY_GYRO_SCALE
            const yaw = data.getInt16(16, true) * SONY_GYRO_SCALE
            const roll = data.getInt16(18, true) * SONY_GYRO_SCALE
            return { yawDegPerSec: -yaw, pitchDegPerSec: -pitch, rollDegPerSec: roll }
        }
        return null
    }

    if (kind === 'steam_deck') {
        // Neptune ID_CONTROLLER_DECK_STATE (64-byte report):
        // With reportId === 0, byte 0 is version 0x01 and byte 2 is type 0x09.
        // With reportId === 0x01 stripped by HID stack, byte 1 is type 0x09 (offset -1).
        let base: number | null = null
        if (reportId === 0x00 && data.byteLength >= 36 && data.getUint8(0) === 0x01 && data.getUint8(2) === 0x09) {
            base = 0
        } else if (reportId === 0x01 && data.byteLength >= 35 && data.getUint8(1) === 0x09) {
            base = -1
        }
        if (base === null) {
            return null
        }
        const pitch = data.getInt16(base + 30, true) * STEAM_GYRO_SCALE
        const roll = data.getInt16(base + 32, true) * STEAM_GYRO_SCALE
        const yaw = data.getInt16(base + 34, true) * STEAM_GYRO_SCALE
        return { yawDegPerSec: -yaw, pitchDegPerSec: -pitch, rollDegPerSec: roll }
    }

    if (kind === 'switch_pro') {
        if (reportId === 0x30 && data.byteLength >= 48) {
            const offsets = [18, 30, 42]
            let sumRoll = 0
            let sumPitch = 0
            let sumYaw = 0
            for (let i = 0; i < offsets.length; i++) {
                const off = offsets[i]
                sumRoll += data.getInt16(off, true)
                sumPitch += data.getInt16(off + 2, true)
                sumYaw += data.getInt16(off + 4, true)
            }
            const roll = (sumRoll / 3) * SWITCH_GYRO_SCALE
            const pitch = (sumPitch / 3) * SWITCH_GYRO_SCALE
            const yaw = (sumYaw / 3) * SWITCH_GYRO_SCALE
            return { yawDegPerSec: -yaw, pitchDegPerSec: -pitch, rollDegPerSec: roll }
        }
        return null
    }

    return null
}
