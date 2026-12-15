import InputChannel from 'xbox-xcloud-player/dist/Channel/Input'
import CompactGamepadDriver, { clampVibrationStrength } from '../../renderer/lib/gamepaddriver'
import { applyButtonRemap, sanitizeButtonRemap } from '../../shared/gamepadRemap'

describe('CompactGamepadDriver sanitizers', () => {
    beforeEach(() => {
        jest.useFakeTimers()
    })

    afterEach(() => {
        jest.useRealTimers()
        jest.restoreAllMocks()
    })

    test('stop() cancels the active-gamepad polling interval leaving 0 timers', () => {
        const origWindow = (global as any).window
        const origNavigator = (global as any).navigator
        const addListener = jest.fn()
        const removeListener = jest.fn()
        Object.defineProperty(global, 'window', {
            configurable: true,
            value: { addEventListener: addListener, removeEventListener: removeListener },
        })
        Object.defineProperty(global, 'navigator', {
            configurable: true,
            value: { getGamepads: jest.fn(() => []) },
        })

        const driver = new CompactGamepadDriver()
        driver.setApplication({
            getChannelProcessor: () => ({
                _inputFps: { count: jest.fn() },
                getGamepadQueue: jest.fn(() => []),
                queueGamepadStates: jest.fn(),
                sendGamepadAdded: jest.fn(),
                sendGamepadRemoved: jest.fn(),
                onMessage: jest.fn(),
            }),
        } as any)

        driver.start()
        driver.run()
        expect(jest.getTimerCount()).toBeGreaterThan(0)

        driver.stop()
        expect(jest.getTimerCount()).toBe(0)
        expect(removeListener).toHaveBeenCalledWith('keydown', expect.any(Function))
        expect(removeListener).toHaveBeenCalledWith('keyup', expect.any(Function))

        Object.defineProperty(global, 'window', { configurable: true, value: origWindow })
        Object.defineProperty(global, 'navigator', { configurable: true, value: origNavigator })
    })

    test('run() reads the controller when the channel is about to send, once per packet, until stop()', () => {
        const origWindow = (global as any).window
        const origNavigator = (global as any).navigator
        const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
        Object.defineProperty(global, 'window', { configurable: true, value: { addEventListener: jest.fn(), removeEventListener: jest.fn() } })
        Object.defineProperty(global, 'navigator', {
            configurable: true,
            value: { getGamepads: jest.fn(() => [{ id: 'Pad', connected: true, mapping: 'standard', buttons, axes: [0, 0, 0, 0] }]) },
        })

        // The real channel: the test must notice if a library update stops calling getGamepadQueue()
        const sent: any[][] = []
        const driver = new CompactGamepadDriver()
        const client: any = { _config: { input_legacykeyboard: false, input_touch: false }, _inputDriver: driver }
        const input: any = new InputChannel('input', client)
        input.send = jest.fn()
        driver.setApplication({ getChannelProcessor: () => input } as any)
        input.start()
        const takeQueue = input.getGamepadQueue
        input.getGamepadQueue = (size?: number) => {
            const frames = takeQueue(size)
            sent.push([...frames])
            return frames
        }

        jest.advanceTimersByTime(16)
        buttons[0].value = 1
        jest.advanceTimersByTime(16)
        expect(sent.map((frames) => frames.map((frame) => frame.A))).toEqual([[0], [1]])

        // A second start of the same channel must not read twice per packet
        driver.run()
        jest.advanceTimersByTime(16)
        expect(sent[2]).toHaveLength(1)

        driver.stop()
        jest.advanceTimersByTime(16)
        expect(sent[3]).toHaveLength(0)

        clearInterval(input._inputInterval)
        Object.defineProperty(global, 'window', { configurable: true, value: origWindow })
        Object.defineProperty(global, 'navigator', { configurable: true, value: origNavigator })
    })

    test('connectedGamepads() compacts empty slots, drops <4-button HIDs, and prioritizes standard controllers first', () => {
        const origNavigator = (global as any).navigator
        const fakeButtons = (n: number) => Array.from({ length: n }, () => ({ pressed: false, value: 0 }))
        Object.defineProperty(global, 'navigator', {
            configurable: true,
            value: {
                getGamepads: jest.fn(() => [
                    null,
                    { id: 'Headset HID', connected: true, mapping: '', buttons: fakeButtons(2), axes: [] },
                    { id: 'Wheel HID', connected: true, mapping: '', buttons: fakeButtons(8), axes: [0] },
                    { id: 'Xbox Wireless Controller', connected: true, mapping: 'standard', buttons: fakeButtons(17), axes: [0, 0, 0, 0] },
                ]),
            },
        })

        const driver = new CompactGamepadDriver()
        const ordered = driver.connectedGamepads()
        expect(ordered.map((g) => g.id)).toEqual(['Xbox Wireless Controller', 'Wheel HID'])

        Object.defineProperty(global, 'navigator', { configurable: true, value: origNavigator })
    })

    test('localCoopEnabled defaults to false (single controller) and announces controllers 1..3 only when enabled', () => {
        const origWindow = (global as any).window
        const origNavigator = (global as any).navigator
        const fakeButtons = (n: number) => Array.from({ length: n }, () => ({ pressed: false, value: 0 }))
        const twoPads = [
            { id: 'Pad 1', connected: true, mapping: 'standard', buttons: fakeButtons(17), axes: [0, 0, 0, 0] },
            { id: 'Pad 2', connected: true, mapping: 'standard', buttons: fakeButtons(17), axes: [0, 0, 0, 0] },
        ]

        Object.defineProperty(global, 'window', {
            configurable: true,
            value: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
        })
        Object.defineProperty(global, 'navigator', {
            configurable: true,
            value: { getGamepads: jest.fn(() => twoPads) },
        })

        const sendGamepadAdded = jest.fn()
        const sendGamepadRemoved = jest.fn()
        const mockApp: any = {
            getChannelProcessor: () => ({
                _inputFps: { count: jest.fn() },
                queueGamepadStates: jest.fn(),
                sendGamepadAdded,
                sendGamepadRemoved,
                onMessage: jest.fn(),
            }),
        }

        // Default: localCoopEnabled = false
        const singleDriver = new CompactGamepadDriver()
        singleDriver.setApplication(mockApp)
        singleDriver.start()
        jest.advanceTimersByTime(600)
        expect(sendGamepadAdded).not.toHaveBeenCalled()
        expect(singleDriver.requestStates()).toHaveLength(1)
        singleDriver.stop()

        // Opt-in: localCoopEnabled = true
        const coopDriver = new CompactGamepadDriver({ localCoopEnabled: true })
        coopDriver.setApplication(mockApp)
        coopDriver.start()
        jest.advanceTimersByTime(600)
        expect(sendGamepadAdded).toHaveBeenCalledWith(1)
        expect(coopDriver.requestStates()).toHaveLength(2)
        coopDriver.stop()

        expect(jest.getTimerCount()).toBe(0)
        Object.defineProperty(global, 'window', { configurable: true, value: origWindow })
        Object.defineProperty(global, 'navigator', { configurable: true, value: origNavigator })
    })

    test('buttonRemap swaps buttons without clobbering, merges many-to-one, sanitizes invalid entries, and applies in requestStates()', () => {
        const origNavigator = (global as any).navigator

        // Sanitizer strips identity mappings and invalid keys/values
        expect(sanitizeButtonRemap({ A: 'B', B: 'A', X: 'X', Evil: 'A', Y: 'NotAButton' })).toEqual({ A: 'B', B: 'A' })

        // Pure swap A <-> B without clobbering
        const swapped = applyButtonRemap({ A: 1, B: 0, X: 0, Y: 0 }, { A: 'B', B: 'A' })
        expect(swapped.A).toBe(0)
        expect(swapped.B).toBe(1)

        // Many-to-one merge (LeftShoulder -> A while A is unpressed)
        const merged = applyButtonRemap({ A: 0, LeftShoulder: 1 }, { LeftShoulder: 'A' })
        expect(merged.A).toBe(1)
        expect(merged.LeftShoulder).toBe(0)

        // End-to-end inside CompactGamepadDriver.requestStates()
        const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: i === 0, value: i === 0 ? 1 : 0 })) // button 0 = A
        Object.defineProperty(global, 'navigator', {
            configurable: true,
            value: {
                getGamepads: jest.fn(() => [
                    { id: 'Xbox Controller', connected: true, mapping: 'standard', buttons, axes: [0, 0, 0, 0] },
                ]),
            },
        })

        const driver = new CompactGamepadDriver({ buttonRemap: { A: 'B', B: 'A' } })
        const states = driver.requestStates()
        expect(states).toHaveLength(1)
        expect(states[0].A).toBe(0)
        expect(states[0].B).toBe(1)

        Object.defineProperty(global, 'navigator', { configurable: true, value: origNavigator })
    })

    test('vibration strength scales rumble magnitudes (0/50/100%) and falls back safely on trigger-rumble rejection', async () => {
        const origNavigator = (global as any).navigator
        const playEffect = jest.fn()
            .mockResolvedValueOnce(undefined)
            .mockRejectedValueOnce(new Error('Unsupported trigger rumble'))
            .mockResolvedValueOnce(undefined)

        const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
        Object.defineProperty(global, 'navigator', {
            configurable: true,
            value: {
                getGamepads: jest.fn(() => [
                    {
                        id: 'Xbox Controller',
                        connected: true,
                        mapping: 'standard',
                        buttons,
                        axes: [0, 0, 0, 0],
                        vibrationActuator: { type: 'trigger-rumble', playEffect },
                    },
                ]),
            },
        })

        expect(clampVibrationStrength(-10)).toBe(0)
        expect(clampVibrationStrength(150)).toBe(100)
        expect(clampVibrationStrength(undefined)).toBe(100)

        const buildVibrationPacket = () => {
            const buf = new ArrayBuffer(13)
            const view = new DataView(buf)
            view.setUint8(0, 128)
            view.setUint8(3, 0) // index 0
            view.setUint8(4, 80) // leftMotor 0.8
            view.setUint8(5, 40) // rightMotor 0.4
            view.setUint8(6, 60) // leftTrigger 0.6
            view.setUint8(7, 20) // rightTrigger 0.2
            view.setUint16(8, 100, true) // duration
            view.setUint16(10, 0, true) // delay
            view.setUint8(12, 0) // repeat
            return view
        }

        // 0% -> no playEffect call
        const driver = new CompactGamepadDriver({ vibrationStrength: 0 })
        driver.playVibration(buildVibrationPacket())
        expect(playEffect).not.toHaveBeenCalled()

        // 50% -> scaled to half
        driver.setVibrationStrength(50)
        driver.playVibration(buildVibrationPacket())
        expect(playEffect).toHaveBeenCalledTimes(1)
        expect(playEffect.mock.calls[0][1]).toMatchObject({
            strongMagnitude: 0.4,
            weakMagnitude: 0.2,
            leftTrigger: 0.3,
            rightTrigger: 0.1,
        })

        // 100% with trigger-rumble rejection -> falls back to strong/weak only
        driver.setVibrationStrength(100)
        driver.playVibration(buildVibrationPacket())
        await Promise.resolve()
        await Promise.resolve()
        expect(playEffect).toHaveBeenCalledTimes(3)
        expect(playEffect.mock.calls[2][1]).toEqual({
            startDelay: 0,
            duration: 100,
            strongMagnitude: 0.8,
            weakMagnitude: 0.4,
        })

        Object.defineProperty(global, 'navigator', { configurable: true, value: origNavigator })
    })

    test('hooks input.onMessage immediately on start/run and ignores null vibrationActuator or uses effects fallback', () => {
        const origWindow = (global as any).window
        const origNavigator = (global as any).navigator
        const origOnMessage = jest.fn()
        const playEffect = jest.fn(() => Promise.resolve())
        let activePads: any[] = [{
            connected: true,
            mapping: 'standard',
            buttons: Array(17).fill({ pressed: false, value: 0 }),
            axes: [0, 0, 0, 0],
            vibrationActuator: null,
        }]

        Object.defineProperty(global, 'window', {
            configurable: true,
            value: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
        })
        Object.defineProperty(global, 'navigator', {
            configurable: true,
            value: { getGamepads: jest.fn(() => activePads) },
        })

        const inputChannel: any = {
            _inputFps: { count: jest.fn() },
            _rumbleEnabled: true,
            getGamepadQueue: jest.fn(() => []),
            queueGamepadStates: jest.fn(),
            onMessage: origOnMessage,
        }

        const driver = new CompactGamepadDriver()
        driver.setApplication({
            getChannelProcessor: (name: string) => (name === 'input' ? inputChannel : undefined),
        } as any)

        // Hooked synchronously on start() before the 500 ms interval fires
        driver.start()
        expect(inputChannel._compactVibration).toBe(true)

        const buf = new ArrayBuffer(13)
        const view = new DataView(buf)
        view.setUint8(0, 128)
        view.setUint8(3, 0)
        view.setUint8(4, 100)
        view.setUint8(5, 50)
        view.setUint16(8, 100, true)

        // Does not throw or fall back to upstream InputChannel.onMessage when vibrationActuator is null
        expect(() => inputChannel.onMessage({ data: buf } as MessageEvent)).not.toThrow()
        expect(origOnMessage).not.toHaveBeenCalled()

        // Falls back to actuator.effects[0] when actuator.type is absent
        activePads = [{
            connected: true,
            mapping: 'standard',
            buttons: Array(17).fill({ pressed: false, value: 0 }),
            axes: [0, 0, 0, 0],
            vibrationActuator: { effects: ['dual-rumble'], playEffect },
        }]
        inputChannel.onMessage({ data: buf } as MessageEvent)
        expect(playEffect).toHaveBeenCalledWith('dual-rumble', expect.objectContaining({ strongMagnitude: 1 }))

        driver.stop()
        Object.defineProperty(global, 'window', { configurable: true, value: origWindow })
        Object.defineProperty(global, 'navigator', { configurable: true, value: origNavigator })
    })
})
