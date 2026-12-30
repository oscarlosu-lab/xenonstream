import { EventEmitter } from 'node:events'
import {
    convertDeviceMotionRotationRate,
    convertScreenGyroReading,
    convertWinRtGyroReading,
    isAllowedGyroHidDevice,
    parseHidGyroReport,
} from '../../shared/gyroProtocol'
import { GyroProcessor, isGyroActiveForState, resolveGyroAxes, sanitizeGyroConfig } from '../../shared/gyroProcessor'
import { registerGyroHidPermissions } from '../../main/helpers/hidPermissions'
import { parseWinRtSensorLine, WinSensorBridge, type NativeGyroPayload, type NativeGyroSubscriber, type SpawnLike } from '../../main/helpers/winSensorBridge'
import CompactGamepadDriver from '../../renderer/lib/gamepaddriver'
import { GyroInputService } from '../../renderer/lib/gyroService'

describe('Gyroscope protocol, WebHID/permission security, WinRT bridge, processor, and driver integration', () => {
    afterEach(() => {
        jest.restoreAllMocks()
    })

    test('WebHID allowlist accepts known controllers, rejects unknown devices, and enforces trusted-origin permission allowlist', () => {
        expect(isAllowedGyroHidDevice(0x054c, 0x0ce6)).toBe(true) // DualSense
        expect(isAllowedGyroHidDevice(0x28de, 0x1205)).toBe(true) // Steam Deck Neptune
        expect(isAllowedGyroHidDevice(0x057e, 0x2009)).toBe(true) // Switch Pro
        expect(isAllowedGyroHidDevice(0x1234, 0x5678)).toBe(false) // Unknown HID

        let deviceHandler: any
        let checkHandler: any
        let requestHandler: any
        let selectHandler: any
        let deviceHandlerCalls = 0
        const mockSession: any = {
            setDevicePermissionHandler: (fn: any) => { deviceHandlerCalls += 1; deviceHandler = fn },
            setPermissionCheckHandler: (fn: any) => { checkHandler = fn },
            setPermissionRequestHandler: (fn: any) => { requestHandler = fn },
            on: (event: string, fn: any) => {
                if (event === 'select-hid-device') selectHandler = fn
            },
        }

        registerGyroHidPermissions(mockSession)
        // Idempotent second call
        registerGyroHidPermissions(mockSession)
        expect(deviceHandlerCalls).toBe(1)

        expect(deviceHandler({ deviceType: 'hid', device: { vendorId: 0x054c, productId: 0x0ce6 } })).toBe(true)
        expect(deviceHandler({ deviceType: 'hid', device: { vendorId: 0xdead, productId: 0xbeef } })).toBe(false)
        expect(deviceHandler({ deviceType: 'usb', device: { vendorId: 0x054c, productId: 0x0ce6 } })).toBe(false)

        // Trusted origins allow required app permissions
        for (const perm of ['sensors', 'hid', 'pointerLock', 'fullscreen', 'media', 'audioCapture', 'clipboard-sanitized-write', 'keyboardLock', 'notifications']) {
            expect(checkHandler({}, perm, 'app://./settings/input.html')).toBe(true)
            expect(checkHandler({}, perm, 'http://localhost:8888/home')).toBe(true)
            expect(checkHandler({}, perm, 'https://evil.example/page')).toBe(false)
        }
        // Disallowed permissions denied even on trusted origin
        for (const perm of ['geolocation', 'usb', 'serial', 'openExternal']) {
            expect(checkHandler({}, perm, 'app://./home.html')).toBe(false)
        }

        const reqResults: boolean[] = []
        const reqCb = (granted: boolean) => { reqResults.push(granted) }
        requestHandler({ getURL: () => 'app://./stream/xcloud' }, 'media', reqCb)
        requestHandler({ getURL: () => 'https://evil.example' }, 'sensors', reqCb)
        requestHandler({ getURL: () => 'app://./stream/xcloud' }, 'geolocation', reqCb)
        expect(reqResults).toEqual([true, false, false])

        let selectedDeviceId = ''
        selectHandler(
            { preventDefault: () => {} },
            {
                deviceList: [
                    { deviceId: 'bad', vendorId: 0xdead, productId: 0xbeef },
                    { deviceId: 'deck', vendorId: 0x28de, productId: 0x1205 },
                ],
            },
            (deviceId?: string) => { selectedDeviceId = deviceId || '' },
        )
        expect(selectedDeviceId).toBe('deck')
    })

    test('parseHidGyroReport decodes DualSense USB/BT, DualShock 4, Steam Deck Neptune, Switch Pro, and rejects short buffers', () => {
        // DualSense USB reportId 0x01
        const dsUsb = new DataView(new ArrayBuffer(24))
        dsUsb.setInt16(15, 1638, true) // ~100 deg/s
        dsUsb.setInt16(17, -1638, true)
        dsUsb.setInt16(19, 819, true)
        const parsedDs = parseHidGyroReport('dualsense', 0x01, dsUsb)
        expect(parsedDs).not.toBeNull()
        expect(parsedDs!.yawDegPerSec).toBeCloseTo(100, 0)
        expect(parsedDs!.pitchDegPerSec).toBeCloseTo(-100, 0)

        // Steam Deck Neptune reportId 0x00, version 0x01, type 0x09
        const deck = new DataView(new ArrayBuffer(64))
        deck.setUint8(0, 0x01)
        deck.setUint8(2, 0x09)
        deck.setInt16(30, -819, true) // pitch
        deck.setInt16(32, 0, true) // roll
        deck.setInt16(34, -1638, true) // yaw
        const parsedDeck = parseHidGyroReport('steam_deck', 0x00, deck)
        expect(parsedDeck).not.toBeNull()
        expect(parsedDeck!.yawDegPerSec).toBeCloseTo(100, 0)
        expect(parsedDeck!.pitchDegPerSec).toBeCloseTo(50, 0)

        // Switch Pro 0x30 (3 samples averaged)
        const sw = new DataView(new ArrayBuffer(49))
        for (const off of [18, 30, 42]) {
            sw.setInt16(off, 100, true)
            sw.setInt16(off + 2, -500, true)
            sw.setInt16(off + 4, -1000, true)
        }
        const parsedSw = parseHidGyroReport('switch_pro', 0x30, sw)
        expect(parsedSw).not.toBeNull()
        expect(parsedSw!.yawDegPerSec).toBeCloseTo(70, 1)
        expect(parsedSw!.pitchDegPerSec).toBeCloseTo(35, 1)

        // Malformed / short buffers
        expect(parseHidGyroReport('dualsense', 0x01, new DataView(new ArrayBuffer(5)))).toBeNull()
        expect(parseHidGyroReport('steam_deck', 0x00, new DataView(new ArrayBuffer(10)))).toBeNull()
    })

    test('GyroProcessor applies deadzone, circular anti-deadzone, activation gates, right_stick clamping, and mouse remainder accumulation', () => {
        const proc = new GyroProcessor()
        const cfg = sanitizeGyroConfig({
            mode: 'right_stick',
            activation: 'left_trigger',
            sensitivity: 100,
            deadzone: 3,
            antiDeadzone: 0,
            smoothing: 0,
            invertX: false,
            invertY: false,
        })

        expect(isGyroActiveForState({ LeftTrigger: 0.1 }, 'left_trigger')).toBe(false)
        expect(isGyroActiveForState({ LeftTrigger: 0.8 }, 'left_trigger')).toBe(true)
        expect(isGyroActiveForState({ RightTrigger: 0.5 }, 'left_or_right_trigger')).toBe(true)
        expect(isGyroActiveForState({ LeftShoulder: 1 }, 'left_bumper')).toBe(true)
        expect(isGyroActiveForState({}, 'always')).toBe(true)

        // Inside deadzone -> 0
        expect(proc.process({ yawDegPerSec: 2, pitchDegPerSec: 1, rollDegPerSec: 0 }, 1 / 60, cfg, true)).toEqual({
            stickX: 0,
            stickY: 0,
            mouseX: 0,
            mouseY: 0,
        })

        // Active right stick output (63 - 3 = 60 deg/s, full = 100 deg/s -> 0.60)
        const stickOut = proc.process({ yawDegPerSec: 63, pitchDegPerSec: 0, rollDegPerSec: 0 }, 1 / 60, cfg, true)
        expect(stickOut.stickX).toBeCloseTo(0.6, 2)

        // Circular anti-deadzone lifts gentle deflections past in-game deadzones
        const antiProc = new GyroProcessor()
        const antiCfg = { ...cfg, antiDeadzone: 12 }
        const gentleOut = antiProc.process({ yawDegPerSec: 13, pitchDegPerSec: 0, rollDegPerSec: 0 }, 1 / 60, antiCfg, true)
        expect(gentleOut.stickX).toBeCloseTo(0.208, 2) // 0.1 + 0.12 * 1 * 0.9

        // Smooth ramp under 5% prevents tremor jump
        const tinyOut = antiProc.process({ yawDegPerSec: 5.5, pitchDegPerSec: 0, rollDegPerSec: 0 }, 1 / 60, antiCfg, true)
        expect(tinyOut.stickX).toBeGreaterThan(0.025)
        expect(tinyOut.stickX).toBeLessThan(0.1)

        // Mouse mode output
        const mouseCfg = { ...cfg, mode: 'mouse' as const }
        const mouseOut = proc.process({ yawDegPerSec: 45, pitchDegPerSec: 0, rollDegPerSec: 0 }, 1 / 60, mouseCfg, true)
        expect(mouseOut.mouseX).toBeGreaterThan(0)
        expect(mouseOut.stickX).toBe(0)
    })

    test('v1.4.3: variance-based stillness auto-calibration zeros -3.1 deg/s resting pitch bias for symmetric UP/DOWN', () => {
        const proc = new GyroProcessor()
        const cfg = sanitizeGyroConfig({
            mode: 'right_stick',
            activation: 'always',
            sensitivity: 100,
            deadzone: 1,
            antiDeadzone: 0,
            smoothing: 0,
            invertX: false,
            invertY: false,
        })

        // Simulate 3.5 seconds of ROG Xbox Ally X resting with -3.1 deg/s pitch bias + slight sensor jitter
        for (let i = 0; i < 210; i++) {
            const jitter = (i % 3 - 1) * 0.2
            proc.process({ yawDegPerSec: 0.4 + jitter, pitchDegPerSec: -3.1 + jitter, rollDegPerSec: 0.2 }, 1 / 60, cfg, true)
        }

        const autoBias = proc.getAutoBias()
        expect(autoBias.biasPitch).toBeLessThan(-2.0)

        // Feed one more second to finish converging smoothly close to -3.1
        for (let i = 0; i < 120; i++) {
            proc.process({ yawDegPerSec: 0.4, pitchDegPerSec: -3.1, rollDegPerSec: 0.2 }, 1 / 60, cfg, true)
        }

        const upOut = proc.process({ yawDegPerSec: 0.4, pitchDegPerSec: -3.1 + 20, rollDegPerSec: 0.2 }, 1 / 60, cfg, true)
        const downOut = proc.process({ yawDegPerSec: 0.4, pitchDegPerSec: -3.1 - 20, rollDegPerSec: 0.2 }, 1 / 60, cfg, true)
        expect(Math.abs(upOut.stickY + downOut.stickY)).toBeLessThan(0.08)

        // Persisted 3-axis manual bias survives yawAxis / swapAxes switches
        const persistedBias = proc.calibrate({ yawDegPerSec: 1.2, pitchDegPerSec: -3.1, rollDegPerSec: -0.8 })
        expect(persistedBias).toEqual({ biasYaw: 1.2, biasPitch: -3.1, biasRoll: -0.8 })
        const swappedCfg = sanitizeGyroConfig({
            mode: 'right_stick',
            activation: 'always',
            yawAxis: 'roll',
            swapAxes: true,
            deadzone: 0,
            antiDeadzone: 0,
            smoothing: 0,
            ...persistedBias,
        })
        const zeroedOut = proc.process({ yawDegPerSec: 1.2, pitchDegPerSec: -3.1, rollDegPerSec: -0.8 }, 1 / 60, swappedCfg, true)
        expect(zeroedOut.stickX).toBeCloseTo(0, 4)
        expect(zeroedOut.stickY).toBeCloseTo(0, 4)
    })

    test('CompactGamepadDriver suppresses Nexus on View+Menu preset, pauses cleanly, and blends pose gyro', () => {
        const origWindowDesc = Object.getOwnPropertyDescriptor(global, 'window')
        const origNavDesc = Object.getOwnPropertyDescriptor(global, 'navigator')
        const fakeButtons = (pressed: number[]) =>
            Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 }))

        const pad: any = {
            id: 'DualSense Wireless Controller',
            connected: true,
            mapping: 'standard',
            buttons: fakeButtons([8, 9]), // View + Menu held
            axes: [0, 0, 0.1, 0],
            pose: { angularVelocity: [0, -1.0, 0] }, // ~ +57.3 deg/s yaw
        }

        let driver: CompactGamepadDriver | null = null
        try {
            Object.defineProperty(global, 'window', {
                configurable: true,
                value: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
            })
            Object.defineProperty(global, 'navigator', {
                configurable: true,
                value: { getGamepads: jest.fn(() => [pad]) },
            })

            driver = new CompactGamepadDriver({
                menuComboPreset: 'view_menu',
                gyroConfig: { mode: 'right_stick', activation: 'always', sensitivity: 100, deadzone: 0, antiDeadzone: 0, smoothing: 0 },
            })
            const mouseFrames: any[] = []
            driver.setApplication({
                getChannelProcessor: () => ({
                    _mouseFrames: mouseFrames,
                    _inputFps: { count: jest.fn() },
                    queueGamepadStates: jest.fn(),
                    onMessage: jest.fn(),
                }),
            } as any)

            const states = driver.requestStates()
            expect(states).toHaveLength(1)
            expect(states[0].Nexus).toBe(0) // Suppressed when menuComboPreset === 'view_menu'
            expect(states[0].RightThumbXAxis).toBeGreaterThan(0.5)

            // Pause outputs neutral frame
            driver.setPaused(true)
            const paused = driver.requestStates()
            expect(paused[0].Menu).toBe(0)
            expect(paused[0].RightThumbXAxis).toBe(0)

            // Switch to mouse gyro mode
            driver.setPaused(false)
            driver.setGyroConfig({ mode: 'mouse', activation: 'always', sensitivity: 100, deadzone: 0, antiDeadzone: 0, smoothing: 0 })
            driver.requestStates()
            expect(mouseFrames.length).toBeGreaterThan(0)
        } finally {
            driver?.stop()
            if (origWindowDesc) Object.defineProperty(global, 'window', origWindowDesc)
            else delete (global as any).window
            if (origNavDesc) Object.defineProperty(global, 'navigator', origNavDesc)
            else delete (global as any).navigator
        }
    })

    test('v1.4.3: rotateXYForScreen matches Chromium SensorReadingRemapper and convertWinRtGyroReading populates raw axes', () => {
        // Blink order: alpha = rx (pitch), beta = ry (yaw), gamma = rz (roll)
        const pitchOnly = convertDeviceMotionRotationRate(60, 0, 0, 0, true)
        expect(pitchOnly.pitchDegPerSec).toBeCloseTo(-60, 3)
        expect(pitchOnly.yawDegPerSec).toBeCloseTo(0, 3)
        expect(pitchOnly.rollDegPerSec).toBeCloseTo(0, 3)
        expect(pitchOnly.rawDegPerSec).toEqual({ x: 60, y: 0, z: 0 })

        const yawOnly = convertDeviceMotionRotationRate(0, -45, 0, 0, true)
        expect(yawOnly.yawDegPerSec).toBeCloseTo(45, 3)
        expect(yawOnly.pitchDegPerSec).toBeCloseTo(0, 3)

        // Chromium RemapSensorReadingXYZ at 90 deg: x' = -y, y' = x
        const rot90 = convertDeviceMotionRotationRate(50, 0, 0, 90, true, { x: 0, y: 9.8, z: 0 })
        expect(rot90.yawDegPerSec).toBeCloseTo(-50, 3)
        expect(rot90.pitchDegPerSec).toBeCloseTo(0, 3)
        expect(rot90.gravity?.x).toBeCloseTo(-9.8, 3)
        expect(rot90.gravity?.y).toBeCloseTo(0, 3)

        // Chromium RemapSensorReadingXYZ at 270 deg: x' = y, y' = -x
        const rot270 = convertDeviceMotionRotationRate(50, 0, 0, 270, true, { x: 0, y: 9.8, z: 0 })
        expect(rot270.yawDegPerSec).toBeCloseTo(50, 3)
        expect(rot270.gravity?.x).toBeCloseTo(9.8, 3)

        // 180 deg flips X & Y
        const rot180 = convertWinRtGyroReading(10, -20, 30, 180, { x: 1, y: 2, z: -9.8 })
        expect(rot180.pitchDegPerSec).toBeCloseTo(10, 3)
        expect(rot180.yawDegPerSec).toBeCloseTo(-20, 3)
        expect(rot180.rollDegPerSec).toBeCloseTo(-30, 3)
        expect(rot180.rawDegPerSec).toEqual({ x: 10, y: -20, z: 30 })
        expect(rot180.gravity).toEqual({ x: -1, y: -2, z: -9.8 })

        // Generic Sensor rad/s -> deg/s with rawDegPerSec
        const sensor = convertScreenGyroReading(0, -1, 0, { x: 0, y: 9.8, z: 0 })
        expect(sensor.yawDegPerSec).toBeCloseTo(57.2958, 2)
        expect(sensor.pitchDegPerSec).toBeCloseTo(0, 2)
        expect(sensor.rawDegPerSec?.y).toBeCloseTo(-57.2958, 2)
    })

    test('v1.4.3: resolveGyroAxes supports Smart Handheld auto, player_space, yaw, roll, combined, and swapAxes', () => {
        // Smart auto responds to BOTH flat horizontal pan (yaw) and steering-wheel tilt (roll) in every posture
        const flatRoll = { yawDegPerSec: 0, pitchDegPerSec: 0, rollDegPerSec: 40, gravity: { x: 0, y: 0, z: 9.8 } }
        expect(resolveGyroAxes(flatRoll, 'auto', false).yaw).toBeGreaterThan(25)

        const flatPan = { yawDegPerSec: 40, pitchDegPerSec: 0, rollDegPerSec: 0, gravity: { x: 0, y: 0, z: 9.8 } }
        expect(resolveGyroAxes(flatPan, 'auto', false).yaw).toBeGreaterThan(25)

        const uprightTurn = { yawDegPerSec: 40, pitchDegPerSec: 0, rollDegPerSec: 0, gravity: { x: 0, y: 9.8, z: 0 } }
        expect(resolveGyroAxes(uprightTurn, 'auto', false).yaw).toBeGreaterThan(25)

        const uprightWheel = { yawDegPerSec: 0, pitchDegPerSec: 0, rollDegPerSec: 40, gravity: { x: 0, y: 9.8, z: 0 } }
        expect(resolveGyroAxes(uprightWheel, 'auto', false).yaw).toBeGreaterThan(25)

        // Overhead/negative gravity flips sign appropriately in smart auto
        const overhead = { yawDegPerSec: 40, pitchDegPerSec: 0, rollDegPerSec: 0, gravity: { x: 0, y: -9.8, z: 0 } }
        expect(resolveGyroAxes(overhead, 'auto', false).yaw).toBeLessThan(-25)

        // Explicit player_space keeps pure JibbSmart gravity projection
        expect(resolveGyroAxes(flatRoll, 'player_space', false).yaw).toBeCloseTo(40, 2)
        expect(resolveGyroAxes(uprightTurn, 'player_space', false).yaw).toBeCloseTo(40, 2)
        const tilted45 = { yawDegPerSec: 40, pitchDegPerSec: 10, rollDegPerSec: 40, gravity: { x: 0, y: 6.9, z: 6.9 } }
        expect(resolveGyroAxes(tilted45, 'player_space', false).yaw).toBeCloseTo(56.57, 1)

        // Manual modes & swap
        expect(resolveGyroAxes(tilted45, 'yaw', false)).toEqual({ yaw: 40, pitch: 10 })
        expect(resolveGyroAxes(tilted45, 'roll', false)).toEqual({ yaw: 40, pitch: 10 })
        expect(resolveGyroAxes(tilted45, 'combined', false)).toEqual({ yaw: 74, pitch: 10 })
        expect(resolveGyroAxes(tilted45, 'yaw', true)).toEqual({ yaw: 10, pitch: 40 })

        // WebHID/Pose samples without gravity stay untouched in auto mode
        const noGrav = { yawDegPerSec: 35, pitchDegPerSec: -12, rollDegPerSec: 99 }
        expect(resolveGyroAxes(noGrav, 'auto', false)).toEqual({ yaw: 35, pitch: -12 })
    })

    test('v1.4.3: parseWinRtSensorLine and WinSensorBridge handle lifecycle, ref-counting, non-win32, and unavailable cache', () => {
        expect(parseWinRtSensorLine('  ')).toBeNull()
        expect(parseWinRtSensorLine('NO_SENSOR')).toEqual({ type: 'unavailable', reason: 'no_sensor' })
        expect(parseWinRtSensorLine('READY|ROG Xbox Ally X RC73XA')).toEqual({ type: 'ready', model: 'ROG Xbox Ally X RC73XA' })
        expect(parseWinRtSensorLine('READY|ROG Xbox Ally X RC73XA|MTA|8')).toEqual({
            type: 'ready',
            model: 'ROG Xbox Ally X RC73XA',
            apartment: 'MTA',
            minGyroMs: 8,
        })
        expect(parseWinRtSensorLine('D|98|1|0|')).toEqual({ type: 'diag', hz: 98, rebinds: 1, nullCount: 0 })
        expect(parseWinRtSensorLine('D|0|2|15|COM error')).toEqual({ type: 'diag', hz: 0, rebinds: 2, nullCount: 15, lastErr: 'COM error' })
        expect(parseWinRtSensorLine('S|10.5|-20.25|3.0|-0.1|-9.8|0.2|1', 1234)).toEqual({
            type: 'sample',
            gx: 10.5,
            gy: -20.25,
            gz: 3.0,
            ax: -0.1,
            ay: -9.8,
            az: 0.2,
            hasAccel: true,
            ts: 1234,
        })
        expect(parseWinRtSensorLine('S|bad|1|2|3|4|5|1')).toBeNull()
        expect(parseWinRtSensorLine('S|1|2')).toBeNull()

        // Non-win32 never spawns
        const linuxSpawn = jest.fn()
        const linuxBridge = new WinSensorBridge({ platform: 'linux', spawnFn: linuxSpawn })
        const sub0 = Object.assign(new EventEmitter(), { isDestroyed: () => false, send: jest.fn() }) as NativeGyroSubscriber
        expect(linuxBridge.subscribe(sub0)).toEqual({ supported: false, active: false, model: '' })
        expect(linuxSpawn).not.toHaveBeenCalled()

        // win32 ref-counted lifecycle
        const fakeChild = Object.assign(new EventEmitter(), {
            stdout: new EventEmitter(),
            kill: jest.fn(() => true),
        }) as unknown as SpawnLike & EventEmitter
        let nowMs = 1000
        const spawnFn = jest.fn((_cmd, args, opts) => {
            expect(args).toContain('-MTA')
            expect(opts.shell).toBeUndefined()
            expect(opts.windowsHide).toBe(true)
            return fakeChild
        })
        const bridge = new WinSensorBridge({ platform: 'win32', spawnFn, nowFn: () => nowMs })
        const sent1: NativeGyroPayload[] = []
        const sent2: NativeGyroPayload[] = []
        const sub1 = Object.assign(new EventEmitter(), {
            isDestroyed: () => false,
            send: (_ch: string, payload: NativeGyroPayload) => { sent1.push(payload) },
        }) as NativeGyroSubscriber
        const sub2 = Object.assign(new EventEmitter(), {
            isDestroyed: () => false,
            send: (_ch: string, payload: NativeGyroPayload) => { sent2.push(payload) },
        }) as NativeGyroSubscriber

        bridge.subscribe(sub1)
        bridge.subscribe(sub2)
        expect(spawnFn).toHaveBeenCalledTimes(1)

        fakeChild.stdout!.emit('data', 'READY|ROG Xbox Ally X\nS|12.0|')
        fakeChild.stdout!.emit('data', '-34.0|5.0|0.0|-9.8|0.0|1\n')
        expect(sent1).toHaveLength(2)
        expect(sent2).toHaveLength(2)
        expect(sent1[0]).toEqual({ type: 'ready', model: 'ROG Xbox Ally X' })
        expect(sent1[1]).toMatchObject({ type: 'sample', gx: 12, gy: -34, gz: 5, hasAccel: true })

        // Destroying sub1 keeps process alive for sub2
        sub1.emit('destroyed')
        expect(fakeChild.kill).not.toHaveBeenCalled()

        // Unsubscribing last subscriber kills process
        bridge.unsubscribe(sub2)
        expect(fakeChild.kill).toHaveBeenCalledTimes(1)

        // Per-WebContents ref-counting: subscribing same subscriber twice requires two unsubscribes
        const fakeChildRef = Object.assign(new EventEmitter(), {
            stdout: new EventEmitter(),
            kill: jest.fn(() => true),
        }) as unknown as SpawnLike & EventEmitter
        spawnFn.mockReturnValueOnce(fakeChildRef)
        bridge.subscribe(sub2)
        bridge.subscribe(sub2)
        expect(spawnFn).toHaveBeenCalledTimes(2)
        bridge.unsubscribe(sub2)
        expect(fakeChildRef.kill).not.toHaveBeenCalled()
        bridge.unsubscribe(sub2)
        expect(fakeChildRef.kill).toHaveBeenCalledTimes(1)

        // Unexpected exit while subscribed schedules auto-restart
        jest.useFakeTimers()
        const fakeChildCrash = Object.assign(new EventEmitter(), {
            stdout: new EventEmitter(),
            kill: jest.fn(() => true),
        }) as unknown as SpawnLike & EventEmitter
        const fakeChildRestart = Object.assign(new EventEmitter(), {
            stdout: new EventEmitter(),
            kill: jest.fn(() => true),
        }) as unknown as SpawnLike & EventEmitter
        try {
            spawnFn.mockReturnValueOnce(fakeChildCrash)
            spawnFn.mockReturnValueOnce(fakeChildRestart)
            bridge.subscribe(sub2)
            expect(spawnFn).toHaveBeenCalledTimes(3)
            fakeChildCrash.emit('exit', 1)
            jest.advanceTimersByTime(1600)
            expect(spawnFn).toHaveBeenCalledTimes(4)
            bridge.unsubscribe(sub2)
            expect(fakeChildRestart.kill).toHaveBeenCalledTimes(1)
        } finally {
            jest.useRealTimers()
            fakeChildRef.stdout?.removeAllListeners()
            fakeChildRef.removeAllListeners()
            fakeChildCrash.stdout?.removeAllListeners()
            fakeChildCrash.removeAllListeners()
            fakeChildRestart.stdout?.removeAllListeners()
            fakeChildRestart.removeAllListeners()
        }

        // NO_SENSOR caches unavailable for 30 s
        const fakeChild2 = Object.assign(new EventEmitter(), {
            stdout: new EventEmitter(),
            kill: jest.fn(() => true),
        }) as unknown as SpawnLike & EventEmitter
        spawnFn.mockReturnValueOnce(fakeChild2)
        bridge.subscribe(sub2)
        fakeChild2.stdout!.emit('data', 'NO_SENSOR\n')
        bridge.unsubscribe(sub2)
        expect(bridge.subscribe(sub2).supported).toBe(false)
        expect(spawnFn).toHaveBeenCalledTimes(5)
        nowMs += 31_000
        bridge.subscribe(sub2)
        expect(spawnFn).toHaveBeenCalledTimes(6)
        bridge.dispose()
        // Cleanly clear all refs in mock test
        fakeChild.stdout?.removeAllListeners()
        fakeChild.removeAllListeners()
        fakeChild2.stdout?.removeAllListeners()
        fakeChild2.removeAllListeners()
        sub1.removeAllListeners()
        sub2.removeAllListeners()
        sub0.removeAllListeners()
    })

    test('v1.4.3: GyroInputService prioritizes winrt_native, keeps generic_sensor active, and zeroes frozen devicemotion buffers', async () => {
        const origWindowDesc = Object.getOwnPropertyDescriptor(global, 'window')
        const origNavDesc = Object.getOwnPropertyDescriptor(global, 'navigator')
        const listeners: Record<string, (e?: any) => void> = {}
        let nativeListener: ((payload: NativeGyroPayload) => void) | null = null
        let stopNativeCalled = false
        let gyroStopped = false
        let accelStopped = false
        let gyroReading: (() => void) | null = null
        let accelReading: (() => void) | null = null
        let fakeNow = 1000
        jest.spyOn(performance, 'now').mockImplementation(() => fakeNow)

        class MockGyroscope {
            x = 0
            y = -1
            z = 0
            addEventListener(ev: string, fn: () => void) {
                if (ev === 'reading') gyroReading = fn
            }
            removeEventListener() {}
            start() {}
            stop() { gyroStopped = true }
        }
        class MockAccelerometer {
            x = 0
            y = 9.8
            z = 0
            addEventListener(ev: string, fn: () => void) {
                if (ev === 'reading') accelReading = fn
            }
            removeEventListener() {}
            start() {}
            stop() { accelStopped = true }
        }

        const service = new GyroInputService()
        const dmService = new GyroInputService()
        try {
            Object.defineProperty(global, 'navigator', { configurable: true, value: {} })
            Object.defineProperty(global, 'window', {
                configurable: true,
                value: {
                    screen: { orientation: { angle: 0 } },
                    Gyroscope: MockGyroscope,
                    Accelerometer: MockAccelerometer,
                    DeviceMotionEvent: function DeviceMotionEvent() {},
                    addEventListener: (ev: string, fn: (e?: any) => void) => { listeners[ev] = fn },
                    removeEventListener: jest.fn(),
                    XenonStream: {
                        startNativeGyro: () => Promise.resolve({ supported: true, active: true, model: 'RC73XA' }),
                        stopNativeGyro: () => { stopNativeCalled = true; return Promise.resolve(true) },
                        onNativeGyro: (fn: (payload: NativeGyroPayload) => void) => {
                            nativeListener = fn
                            return () => { nativeListener = null }
                        },
                    },
                },
            })

            service.start()

            // 1) Exclusive WinRT ownership: browser sensors are NOT started while native WinRT is active
            expect(gyroReading).toBeNull()
            expect(accelReading).toBeNull()
            expect(listeners.devicemotion).toBeUndefined()
            nativeListener?.({ type: 'ready', model: 'RC73XA' })
            nativeListener?.({ type: 'sample', gx: 10, gy: -30, gz: 5, ax: 0, ay: -9.8, az: 0, hasAccel: true, ts: fakeNow })

            const padWithPose: any = { connected: true, pose: { angularVelocity: [1, 1, 1] } }
            const winRtConsumed = service.consumeSample([padWithPose], fakeNow)
            expect(winRtConsumed?.source).toBe('winrt_native')
            expect(winRtConsumed?.sample.yawDegPerSec).toBeCloseTo(30, 1)
            expect(service.getStatus().deviceName).toContain('RC73XA')
            expect(gyroReading).toBeNull()

            // 2) While winrt is within its 1000 ms priority window (e.g. 300 ms gap), never flicker or open browser sensors
            fakeNow += 300
            expect(service.consumeSample([], fakeNow)).toBeNull()
            expect(gyroReading).toBeNull()

            // After winrt goes idle (>1000 ms), browser sensors lazily start and generic_sensor stays active
            fakeNow += 800
            expect(service.consumeSample([], fakeNow)).toBeNull()
            expect(gyroReading).not.toBeNull()
            gyroReading?.()
            listeners.devicemotion?.({ rotationRate: { alpha: 80, beta: 0, gamma: 0 } })
            expect(service.consumeSample([], fakeNow)?.source).toBe('generic_sensor')
            expect(service.getStatus().hz).toBeGreaterThanOrEqual(1)

            fakeNow += 500 // paused ON_CHANGE (>450 ms) -> still generic_sensor, velocity zeroed
            const pausedGeneric = service.consumeSample([], fakeNow)
            expect(pausedGeneric?.source).toBe('generic_sensor')
            expect(pausedGeneric?.sample.yawDegPerSec).toBe(0)

            service.stop()
            expect(gyroStopped).toBe(true)
            expect(accelStopped).toBe(true)
            expect(stopNativeCalled).toBe(true)

            // 3) DeviceMotion frozen shared-memory buffer detector zeroes stuck 35.7 deg/s after 450 ms
            delete (global as any).window.Gyroscope
            delete (global as any).window.Accelerometer
            delete (global as any).window.XenonStream
            fakeNow = 5000
            dmService.start()
            listeners.devicemotion?.({
                rotationRate: { alpha: -0.8, beta: -35.7, gamma: -29.0 },
                accelerationIncludingGravity: { x: 0, y: 9.8, z: 0 },
            })
            expect(dmService.consumeSample([], fakeNow)?.sample.yawDegPerSec).toBeCloseTo(35.7, 1)

            fakeNow += 500
            listeners.devicemotion?.({
                rotationRate: { alpha: -0.8, beta: -35.7, gamma: -29.0 },
                accelerationIncludingGravity: { x: 0, y: 9.8, z: 0 },
            })
            const unfrozen = dmService.consumeSample([], fakeNow)
            expect(unfrozen?.source).toBe('devicemotion')
            expect(unfrozen?.sample.yawDegPerSec).toBe(0)
            expect(unfrozen?.sample.pitchDegPerSec).toBe(0)
            expect(unfrozen?.sample.rollDegPerSec).toBe(0)
            expect(unfrozen?.sample.gravity?.y).toBeCloseTo(9.8, 1)
        } finally {
            service.stop()
            dmService.stop()
            await Promise.resolve()
            if (origWindowDesc) Object.defineProperty(global, 'window', origWindowDesc)
            else delete (global as any).window
            if (origNavDesc) Object.defineProperty(global, 'navigator', origNavDesc)
            else delete (global as any).navigator
        }
    })

    test('v1.4.4: GyroProcessor protects autoBias during active aiming, slow pans, gravity shifts, and manual bias', () => {
        // 1) Holding left_trigger during a steady 4 deg/s aiming turn never corrupts autoBias
        const procTrigger = new GyroProcessor()
        const triggerCfg = sanitizeGyroConfig({
            mode: 'right_stick',
            activation: 'left_trigger',
            deadzone: 0,
            antiDeadzone: 0,
            smoothing: 0,
        })
        for (let i = 0; i < 150; i++) {
            procTrigger.process({ yawDegPerSec: 4.0, pitchDegPerSec: 0, rollDegPerSec: 0 }, 1 / 60, triggerCfg, true)
        }
        expect(procTrigger.getAutoBias().biasYaw).toBe(0)

        // 2) Steady 9 deg/s pan in always mode exceeds STILLNESS_MAX_ABS_DPS (6.5) -> never absorbed
        const procPan = new GyroProcessor()
        const alwaysCfg = sanitizeGyroConfig({
            mode: 'right_stick',
            activation: 'always',
            deadzone: 0,
            antiDeadzone: 0,
            smoothing: 0,
        })
        for (let i = 0; i < 150; i++) {
            procPan.process({ yawDegPerSec: 9.0, pitchDegPerSec: 0, rollDegPerSec: 0 }, 1 / 60, alwaysCfg, true)
        }
        expect(procPan.getAutoBias().biasYaw).toBe(0)

        // 3) Steady 3 deg/s drift while tilting gravity (gy shifting by 0.5 m/s^2) -> never absorbed
        const procGrav = new GyroProcessor()
        for (let i = 0; i < 150; i++) {
            const gy = i % 2 === 0 ? 6.5 : 7.0
            procGrav.process(
                { yawDegPerSec: 0, pitchDegPerSec: 3.0, rollDegPerSec: 0, gravity: { x: 0, y: gy, z: 6.9 } },
                1 / 60,
                alwaysCfg,
                true,
            )
        }
        expect(procGrav.getAutoBias().biasPitch).toBe(0)

        // 4) Persisted manual bias keeps autoBias frozen at 0
        const procManual = new GyroProcessor()
        const manualCfg = sanitizeGyroConfig({
            mode: 'right_stick',
            activation: 'always',
            deadzone: 0,
            antiDeadzone: 0,
            smoothing: 0,
            biasPitch: -3.1,
        })
        for (let i = 0; i < 150; i++) {
            procManual.process({ yawDegPerSec: 0.5, pitchDegPerSec: -3.1, rollDegPerSec: 0.2 }, 1 / 60, manualCfg, true)
        }
        expect(procManual.getAutoBias()).toEqual({ biasYaw: 0, biasPitch: 0, biasRoll: 0 })
    })

    test('v1.4.4: CompactGamepadDriver holds right_stick gyro briefly across single-tick polling gaps and clears when stale or inactive', () => {
        const origWindowDesc = Object.getOwnPropertyDescriptor(global, 'window')
        const origNavDesc = Object.getOwnPropertyDescriptor(global, 'navigator')
        let fakeNow = 1000
        const perfSpy = jest.spyOn(performance, 'now').mockImplementation(() => fakeNow)
        const fakeButtons = (lt: number) =>
            Array.from({ length: 17 }, (_, i) => ({ pressed: i === 6 && lt > 0, value: i === 6 ? lt : 0 }))

        let ltVal = 1
        const pad: any = {
            id: 'ROG Xbox Ally X',
            connected: true,
            mapping: 'standard',
            get buttons() { return fakeButtons(ltVal) },
            axes: [0, 0, 0, 0],
        }
        let driver: CompactGamepadDriver | null = null
        try {
            Object.defineProperty(global, 'window', {
                configurable: true,
                value: { addEventListener: () => {}, removeEventListener: () => {} },
            })
            Object.defineProperty(global, 'navigator', {
                configurable: true,
                value: { getGamepads: () => [pad] },
            })

            driver = new CompactGamepadDriver({
                gyroConfig: { mode: 'right_stick', activation: 'left_trigger', sensitivity: 100, deadzone: 0, antiDeadzone: 0, smoothing: 0 },
            })
            driver.setApplication({ getChannelProcessor: () => undefined } as any)
            driver.start()

            // Feed one sample through the driver's gyro service
            const service = driver._gyroService!
            const origConsume = service.consumeSample.bind(service)
            let calls = 0
            service.consumeSample = (pads, now) => {
                calls += 1
                if (calls === 1) {
                    return { sample: { yawDegPerSec: 60, pitchDegPerSec: 0, rollDegPerSec: 0 }, dtSec: 1 / 60, source: 'winrt_native' }
                }
                return null
            }

            const s1 = driver.requestStates()
            expect(s1[0].RightThumbXAxis).toBeCloseTo(0.6, 2)

            // 16 ms later: single missed sample holds smoothly instead of snapping to 0
            fakeNow += 16
            const s2 = driver.requestStates()
            expect(s2[0].RightThumbXAxis).toBeCloseTo(0.6, 2)

            // >120 ms later: stale hold clears to 0
            fakeNow += 150
            const s3 = driver.requestStates()
            expect(s3[0].RightThumbXAxis).toBe(0)

            // Re-seed and verify releasing trigger clears immediately
            calls = 0
            driver.requestStates()
            fakeNow += 16
            ltVal = 0
            const s4 = driver.requestStates()
            expect(s4[0].RightThumbXAxis).toBe(0)

            service.consumeSample = origConsume
        } finally {
            perfSpy.mockRestore()
            driver?.stop()
            if (origWindowDesc) Object.defineProperty(global, 'window', origWindowDesc)
            else delete (global as any).window
            if (origNavDesc) Object.defineProperty(global, 'navigator', origNavDesc)
            else delete (global as any).navigator
        }
    })

    test('ROG Ally X regression: filtered gravity, smooth auto-axis sign, no roll drop, and opposing wrist preservation', () => {
        // 1) Smooth sign transition across -4.5 m/s^2 (no step flip)
        const justAbove = resolveGyroAxes({ yawDegPerSec: 40, pitchDegPerSec: 0, rollDegPerSec: 0, gravity: { x: 0, y: -4.4, z: 7 } }, 'auto', false).yaw
        const justBelow = resolveGyroAxes({ yawDegPerSec: 40, pitchDegPerSec: 0, rollDegPerSec: 0, gravity: { x: 0, y: -4.6, z: 7 } }, 'auto', false).yaw
        expect(Math.abs(justAbove - justBelow)).toBeLessThan(8)

        // 2) Never drops roll when yzMag < 2.0
        const lowYz = resolveGyroAxes({ yawDegPerSec: -20, pitchDegPerSec: 0, rollDegPerSec: 237, gravity: { x: 4.1, y: -1.38, z: 0.4 } }, 'auto', false)
        expect(lowYz.yaw).toBeGreaterThan(150)

        // 3) Dominant roll stays strong despite opposing wrist yaw coupling
        const opposing = resolveGyroAxes({ yawDegPerSec: -128.84, pitchDegPerSec: 0, rollDegPerSec: 335.08, gravity: { x: -8.63, y: 14.0, z: 6.43 } }, 'auto', false)
        expect(opposing.yaw).toBeGreaterThan(180)

        // 4) Replay exact ROG Xbox Ally X fast_pan 2G spikes (ay=19.5, low-YZ drops) through GyroProcessor
        const proc = new GyroProcessor()
        const cfg = sanitizeGyroConfig({
            mode: 'right_stick',
            activation: 'always',
            yawAxis: 'auto',
            sensitivity: 100,
            deadzone: 2,
            antiDeadzone: 12,
            smoothing: 20,
            invertX: false,
            invertY: true,
        })
        // Seed normal handheld gravity (tilted upright)
        proc.process({ yawDegPerSec: 0, pitchDegPerSec: 0, rollDegPerSec: 0, gravity: { x: 0, y: 7.5, z: 6.2 } }, 0.05, cfg, true)
        const spikes = [
            { y: -23.31, p: -64.88, r: 237.43, g: { x: 4.09, y: -1.38, z: 0.4 } },
            { y: 53.28, p: 30.52, r: -170.1, g: { x: 7.07, y: -0.79, z: -1.76 } },
            { y: -26.0, p: -56.64, r: 248.23, g: { x: -1.66, y: 0.62, z: 1.79 } },
            { y: 51.94, p: 60.24, r: -184.08, g: { x: 5.6, y: -0.67, z: -0.66 } },
            { y: -19.04, p: -53.28, r: 101.99, g: { x: 3.83, y: -0.65, z: 1.54 } },
        ]
        for (const s of spikes) {
            const out = proc.process({ yawDegPerSec: s.y, pitchDegPerSec: s.p, rollDegPerSec: s.r, gravity: s.g }, 0.05, cfg, true)
            expect(Math.sign(out.stickX)).toBe(Math.sign(s.r))
            expect(Math.abs(out.stickX)).toBeGreaterThan(0.3)
        }
    })

    test('ROG Ally X regression: WinSensorBridge deliveryMode, diag heartbeat watchdog keepalive, and transient NO_SENSOR retry', () => {
        expect(parseWinRtSensorLine('READY|ROG Xbox Ally X|MTA|10|10|1|10|10|ev_th0')).toEqual({
            type: 'ready',
            model: 'ROG Xbox Ally X',
            apartment: 'MTA',
            minGyroMs: 10,
            actualGyroMs: 10,
            hasAccelDevice: true,
            minAccelMs: 10,
            actualAccelMs: 10,
            deliveryMode: 'ev_th0',
        })

        jest.useFakeTimers()
        let nowMs = 1000
        const children: Array<SpawnLike & EventEmitter> = []
        const spawnFn = jest.fn(() => {
            const c = Object.assign(new EventEmitter(), {
                stdout: new EventEmitter(),
                stderr: new EventEmitter(),
                kill: jest.fn(() => true),
            }) as unknown as SpawnLike & EventEmitter
            children.push(c)
            return c
        })
        const bridge = new WinSensorBridge({ platform: 'win32', spawnFn, nowFn: () => nowMs })
        const sent: NativeGyroPayload[] = []
        const sub = Object.assign(new EventEmitter(), {
            isDestroyed: () => false,
            send: (_ch: string, payload: NativeGyroPayload) => { sent.push(payload) },
        }) as NativeGyroSubscriber

        try {
            bridge.subscribe(sub)
            expect(spawnFn).toHaveBeenCalledTimes(1)
            children[0].stdout!.emit('data', 'READY|ROG Xbox Ally X RC73XA|MTA|10|10|1|10|10|ev_th0\n')

            // 10 s of stillness with 1 Hz D| heartbeats must NOT trip the 5 s watchdog
            for (let i = 0; i < 10; i++) {
                nowMs += 1000
                children[0].stdout!.emit('data', 'D|50|0|0|0|\n')
                jest.advanceTimersByTime(1000)
            }
            expect(children[0].kill).not.toHaveBeenCalled()
            expect(spawnFn).toHaveBeenCalledTimes(1)

            // Transient NO_SENSOR after READY retries up to 3 times instead of locking out forever
            children[0].stdout!.emit('data', 'NO_SENSOR\n')
            children[0].emit('exit', 0)
            jest.advanceTimersByTime(1600)
            expect(spawnFn).toHaveBeenCalledTimes(2)
            expect(bridge.getStatus().supported).toBe(true)

            bridge.dispose()
        } finally {
            jest.useRealTimers()
            for (const c of children) {
                c.stdout?.removeAllListeners()
                c.stderr?.removeAllListeners()
                c.removeAllListeners()
            }
            sub.removeAllListeners()
        }
    })

    test('ROG Ally X regression: GyroInputService diag heartbeats keep winrt_native active without flapping to generic_sensor', () => {
        const origWindowDesc = Object.getOwnPropertyDescriptor(global, 'window')
        const origNavDesc = Object.getOwnPropertyDescriptor(global, 'navigator')
        let nativeListener: ((payload: NativeGyroPayload) => void) | null = null
        let gyroCreated = false
        let fakeNow = 1000
        const perfSpy = jest.spyOn(performance, 'now').mockImplementation(() => fakeNow)

        class MockGyroscope {
            constructor() { gyroCreated = true }
            addEventListener() {}
            removeEventListener() {}
            start() {}
            stop() {}
        }

        const service = new GyroInputService()
        try {
            Object.defineProperty(global, 'navigator', { configurable: true, value: {} })
            Object.defineProperty(global, 'window', {
                configurable: true,
                value: {
                    screen: { orientation: { angle: 0 } },
                    Gyroscope: MockGyroscope,
                    DeviceMotionEvent: function DeviceMotionEvent() {},
                    addEventListener: () => {},
                    removeEventListener: () => {},
                    XenonStream: {
                        startNativeGyro: () => Promise.resolve({ supported: true, active: true, model: 'RC73XA' }),
                        stopNativeGyro: () => Promise.resolve(true),
                        onNativeGyro: (fn: (payload: NativeGyroPayload) => void) => {
                            nativeListener = fn
                            return () => { nativeListener = null }
                        },
                    },
                },
            })

            service.start()
            nativeListener?.({ type: 'ready', model: 'RC73XA', deliveryMode: 'ev_th0' })
            nativeListener?.({ type: 'sample', gx: 0, gy: 0, gz: 0, ax: 0, ay: -7.5, az: -6.2, hasAccel: true, sensorTs: '1', isNew: true, ts: fakeNow })

            // Advance 5 seconds sending diag heartbeats every 900 ms with no new sample events
            for (let i = 0; i < 6; i++) {
                fakeNow += 900
                nativeListener?.({ type: 'diag', hz: 50, freshHz: 0, rebinds: 0, nullCount: 0 })
                expect(service.consumeSample([], fakeNow)).toBeNull()
                expect(gyroCreated).toBe(false)
                expect(service.getStatus().source).toBe('winrt_native')
            }

            // A transient NO_SENSOR retry does not flap to Generic Sensor immediately
            nativeListener?.({ type: 'unavailable', reason: 'transient_no_sensor' })
            expect(gyroCreated).toBe(false)
            expect(service.getStatus().source).toBe('winrt_native')

            // Zero-Hz diag heartbeats must NOT keep winrt_native pinned forever
            fakeNow += 1200
            nativeListener?.({ type: 'diag', hz: 0, freshHz: 0, rebinds: 0, nullCount: 0 })
            expect(service.getStatus().source).not.toBe('winrt_native')
            expect(service.consumeSample([], fakeNow)).toBeNull()
            expect(gyroCreated).toBe(true)
        } finally {
            service.stop()
            perfSpy.mockRestore()
            if (origWindowDesc) Object.defineProperty(global, 'window', origWindowDesc)
            else delete (global as any).window
            if (origNavDesc) Object.defineProperty(global, 'navigator', origNavDesc)
            else delete (global as any).navigator
        }
    })
})
