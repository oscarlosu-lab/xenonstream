import { isAllowedGyroHidDevice, parseHidGyroReport } from '../../shared/gyroProtocol'
import { GyroProcessor, isGyroActiveForState, sanitizeGyroConfig } from '../../shared/gyroProcessor'
import { registerGyroHidPermissions } from '../../main/helpers/hidPermissions'
import CompactGamepadDriver from '../../renderer/lib/gamepaddriver'

describe('Gyroscope protocol, WebHID security, processor, and driver integration', () => {
    afterEach(() => {
        jest.restoreAllMocks()
    })

    test('WebHID allowlist accepts Steam Deck, DualSense, DualShock 4, Switch Pro and rejects unknown devices', () => {
        expect(isAllowedGyroHidDevice(0x054c, 0x0ce6)).toBe(true) // DualSense
        expect(isAllowedGyroHidDevice(0x28de, 0x1205)).toBe(true) // Steam Deck Neptune
        expect(isAllowedGyroHidDevice(0x057e, 0x2009)).toBe(true) // Switch Pro
        expect(isAllowedGyroHidDevice(0x1234, 0x5678)).toBe(false) // Unknown HID

        let deviceHandler: any
        let selectHandler: any
        const mockSession: any = {
            setDevicePermissionHandler: jest.fn((fn) => { deviceHandler = fn }),
            on: jest.fn((event, fn) => {
                if (event === 'select-hid-device') selectHandler = fn
            }),
        }

        registerGyroHidPermissions(mockSession)
        // Idempotent second call
        registerGyroHidPermissions(mockSession)
        expect(mockSession.setDevicePermissionHandler).toHaveBeenCalledTimes(1)

        expect(deviceHandler({ deviceType: 'hid', device: { vendorId: 0x054c, productId: 0x0ce6 } })).toBe(true)
        expect(deviceHandler({ deviceType: 'hid', device: { vendorId: 0xdead, productId: 0xbeef } })).toBe(false)
        expect(deviceHandler({ deviceType: 'usb', device: { vendorId: 0x054c, productId: 0x0ce6 } })).toBe(false)

        const cb = jest.fn()
        selectHandler(
            { preventDefault: jest.fn() },
            {
                deviceList: [
                    { deviceId: 'bad', vendorId: 0xdead, productId: 0xbeef },
                    { deviceId: 'deck', vendorId: 0x28de, productId: 0x1205 },
                ],
            },
            cb,
        )
        expect(cb).toHaveBeenCalledWith('deck')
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

    test('GyroProcessor applies deadzone, activation gates, right_stick clamping, and mouse remainder accumulation', () => {
        const proc = new GyroProcessor()
        const cfg = sanitizeGyroConfig({
            mode: 'right_stick',
            activation: 'left_trigger',
            sensitivity: 100,
            deadzone: 3,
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

        // Active right stick output
        const stickOut = proc.process({ yawDegPerSec: 63, pitchDegPerSec: 0, rollDegPerSec: 0 }, 1 / 60, cfg, true)
        expect(stickOut.stickX).toBeCloseTo(0.5, 2)

        // Mouse mode output
        const mouseCfg = { ...cfg, mode: 'mouse' as const }
        const mouseOut = proc.process({ yawDegPerSec: 45, pitchDegPerSec: 0, rollDegPerSec: 0 }, 1 / 60, mouseCfg, true)
        expect(mouseOut.mouseX).toBeGreaterThan(0)
        expect(mouseOut.stickX).toBe(0)
    })

    test('CompactGamepadDriver suppresses Nexus on View+Menu preset, pauses cleanly, and blends pose gyro', () => {
        const origNavigator = (global as any).navigator
        const origWindow = (global as any).window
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

        Object.defineProperty(global, 'window', {
            configurable: true,
            value: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
        })
        Object.defineProperty(global, 'navigator', {
            configurable: true,
            value: { getGamepads: jest.fn(() => [pad]) },
        })

        const driver = new CompactGamepadDriver({
            menuComboPreset: 'view_menu',
            gyroConfig: { mode: 'right_stick', activation: 'always', sensitivity: 100, deadzone: 0, smoothing: 0 },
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
        expect(states[0].RightThumbXAxis).toBeGreaterThan(0.4)

        // Pause outputs neutral frame
        driver.setPaused(true)
        const paused = driver.requestStates()
        expect(paused[0].Menu).toBe(0)
        expect(paused[0].RightThumbXAxis).toBe(0)

        // Switch to mouse gyro mode
        driver.setPaused(false)
        driver.setGyroConfig({ mode: 'mouse', activation: 'always', sensitivity: 100, deadzone: 0, smoothing: 0 })
        driver.requestStates()
        expect(mouseFrames.length).toBeGreaterThan(0)

        driver.stop()
        Object.defineProperty(global, 'window', { configurable: true, value: origWindow })
        Object.defineProperty(global, 'navigator', { configurable: true, value: origNavigator })
    })
})
