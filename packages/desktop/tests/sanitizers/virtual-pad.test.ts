import {
    DEFAULT_FEEL,
    DEFAULT_MOUSE_SHAPE,
    MIN_PRESS_MS,
    MouseCamera,
    MouseSteering,
    mergePadStates,
    neutralPadState,
    PadState,
    sanitizeBindings,
    shapeMagnitude,
    shapeMouseSpeed,
    STEER_FULL_LOCK_PX,
    VirtualPad,
    VirtualPadConfig,
    WHEEL_PULSE_MS,
} from '../../shared/virtualPad'

function config(partial: Partial<VirtualPadConfig> = {}): Partial<VirtualPadConfig> {
    return {
        bindings: { KeyW: ['LeftStickUp'], KeyD: ['LeftStickRight'], Space: ['A'], ...(partial.bindings || {}) },
        mouseMode: partial.mouseMode ?? 'camera',
        mouse: { ...DEFAULT_MOUSE_SHAPE, ...(partial.mouse || {}) },
        feel: { ...DEFAULT_FEEL, ...(partial.feel || {}) },
    }
}

/** Mouse moving at `speed` px/ms on X from t=0 to t=duration, as events every `eventMs`; read every `readMs`. */
function runCamera(eventMs: number, readMs: number, speed: number, duration: number, until: number, shape = DEFAULT_MOUSE_SHAPE) {
    const camera = new MouseCamera()
    const reads: { t: number; x: number }[] = []
    let nextEvent = eventMs
    let nextRead = readMs
    while (nextRead <= until) {
        while (nextEvent <= nextRead && nextEvent <= duration) {
            camera.record(nextEvent, speed * eventMs, 0)
            nextEvent += eventMs
        }
        reads.push({ t: nextRead, x: camera.sample(nextRead, shape).x })
        nextRead += readMs
    }
    return reads
}

function valueAt(reads: { t: number; x: number }[], t: number): number {
    let best = reads[0]
    for (const read of reads) {
        if (read.t <= t) {
            best = read
        }
    }
    return best.x
}

describe('Mouse camera (mouse -> right stick)', () => {
    test('frame-rate independent: small or large events, read at 4 / 7 / 16.7 ms give the same stick', () => {
        const speed = 0.5
        const results: number[] = []
        for (const eventMs of [1, 8]) {
            for (const readMs of [4, 7, 16.7]) {
                const reads = runCamera(eventMs, readMs, speed, 400, 300)
                results.push(valueAt(reads, 300))
            }
        }
        const expected = shapeMouseSpeed(speed, 0, DEFAULT_MOUSE_SHAPE).x
        for (const value of results) {
            expect(value).toBeGreaterThan(0)
            expect(Math.abs(value - expected)).toBeLessThan(0.08)
        }
        expect(Math.max(...results) - Math.min(...results)).toBeLessThan(0.1)
    })

    test('the window empties when the mouse stops and the stick returns to exactly 0', () => {
        const camera = new MouseCamera()
        for (let t = 1; t <= 100; t++) {
            camera.record(t, 1, 0)
        }
        expect(camera.sample(100, DEFAULT_MOUSE_SHAPE).x).toBeGreaterThan(0.5)
        let x = 1
        for (let t = 104; t <= 400; t += 4) {
            x = camera.sample(t, DEFAULT_MOUSE_SHAPE).x
        }
        expect(x).toBe(0)
        expect(camera.velocity(400).vx).toBe(0)
    })

    test('speed is the movement inside the window divided by the window length', () => {
        const camera = new MouseCamera()
        camera.record(90, 10, 5)
        camera.record(95, 15, 0)
        camera.record(60, 100, 0) // outside the window
        const v = camera.velocity(100, 25)
        expect(v.vx).toBeCloseTo(25 / 25)
        expect(v.vy).toBeCloseTo(5 / 25)
    })

    test('smoothing follows elapsed time, not the number of reads', () => {
        const shape = { ...DEFAULT_MOUSE_SHAPE, smoothingMs: 40 }
        const once = new MouseCamera()
        const often = new MouseCamera()
        for (const camera of [once, often]) {
            camera.sample(0, shape)
            for (let t = 1; t <= 200; t++) {
                camera.record(t, 1, 0)
            }
        }
        const a = once.sample(40, shape).x
        let b = 0
        for (let t = 2; t <= 40; t += 2) {
            b = often.sample(t, shape).x
        }
        // Target is constant after the window fills (25 ms): both approach it, about equally
        expect(Math.abs(a - b)).toBeLessThan(0.15)
        expect(b).toBeGreaterThan(0)
    })

    test('smoothing 0 follows the target at once', () => {
        const shape = { ...DEFAULT_MOUSE_SHAPE, smoothingMs: 0 }
        const camera = new MouseCamera()
        camera.sample(0, shape)
        camera.record(10, 25, 0)
        expect(camera.sample(10, shape).x).toBeCloseTo(shapeMouseSpeed(1, 0, shape).x)
    })
})

describe('Shaping', () => {
    test('curve, dead-zone push and clamp', () => {
        expect(shapeMagnitude(0, 1.3, 0.15)).toBe(0)
        expect(shapeMagnitude(0.0001, 1.3, 0.15)).toBeGreaterThanOrEqual(0.15)
        expect(shapeMagnitude(1, 1.3, 0.15)).toBeCloseTo(1)
        expect(shapeMagnitude(5, 1.3, 0.15)).toBeCloseTo(1)
        expect(shapeMagnitude(0.5, 2, 0)).toBeCloseTo(0.25)
        expect(shapeMagnitude(0.5, 1, 0.4)).toBeCloseTo(0.4 + 0.6 * 0.5)
    })

    test('1 px/ms at sensitivity 50 reaches full deflection; direction preserved radially', () => {
        const full = shapeMouseSpeed(1, 0, DEFAULT_MOUSE_SHAPE)
        expect(full.x).toBeCloseTo(1)
        const diag = shapeMouseSpeed(0.3, 0.4, { ...DEFAULT_MOUSE_SHAPE, push: 0 })
        expect(diag.y / diag.x).toBeCloseTo(0.4 / 0.3)
        const big = shapeMouseSpeed(3, 4, DEFAULT_MOUSE_SHAPE)
        expect(Math.hypot(big.x, big.y)).toBeCloseTo(1)
        expect(big.y / big.x).toBeCloseTo(4 / 3)
    })

    test('invert Y and Y ratio', () => {
        const base = { ...DEFAULT_MOUSE_SHAPE, push: 0, curve: 1 }
        expect(shapeMouseSpeed(0, 0.2, { ...base, invertY: true }).y).toBeCloseTo(-0.2)
        expect(shapeMouseSpeed(0, 0.2, { ...base, yRatio: 2 }).y).toBeCloseTo(0.4)
        expect(shapeMouseSpeed(0, 0.2, { ...base, yRatio: 0.5 }).y).toBeCloseTo(0.1)
    })

    test('sensitivity scales speed', () => {
        const base = { ...DEFAULT_MOUSE_SHAPE, push: 0, curve: 1 }
        expect(shapeMouseSpeed(0.25, 0, { ...base, sensitivity: 100 }).x).toBeCloseTo(0.5)
    })
})

describe('Steering (mouse X -> left stick X)', () => {
    const shape = { ...DEFAULT_MOUSE_SHAPE, curve: 1, push: 0 }

    test('accumulates, stays put and clamps', () => {
        const steering = new MouseSteering()
        steering.record(10, STEER_FULL_LOCK_PX / 2)
        expect(steering.sample(20, shape)).toBeCloseTo(0.5)
        expect(steering.sample(500, shape)).toBeCloseTo(0.5)
        steering.record(510, STEER_FULL_LOCK_PX * 3)
        expect(steering.sample(520, shape)).toBe(1)
        steering.record(530, -STEER_FULL_LOCK_PX * 0.5)
        expect(steering.sample(540, shape)).toBeCloseTo(0.5)
    })

    test('same result whether read often or once', () => {
        const a = new MouseSteering()
        const b = new MouseSteering()
        for (let t = 1; t <= 100; t++) {
            a.record(t, 1)
            b.record(t, 1)
            if (t % 4 === 0) {
                a.sample(t, shape)
            }
        }
        expect(a.sample(100, shape)).toBeCloseTo(b.sample(100, shape))
    })

    test('optional return to centre decays by elapsed time; 0 keeps the position', () => {
        const decaying = new MouseSteering()
        const returning = { ...shape, steerReturnMs: 100 }
        decaying.record(0, STEER_FULL_LOCK_PX)
        decaying.sample(0, returning)
        expect(decaying.sample(100, returning)).toBeCloseTo(Math.exp(-1), 2)
        for (let t = 200; t <= 3000; t += 100) {
            decaying.sample(t, returning)
        }
        expect(decaying.sample(3000, returning)).toBe(0)
    })

    test('curve and push apply to the position; snap to centre', () => {
        const steering = new MouseSteering()
        const curved = { ...DEFAULT_MOUSE_SHAPE, curve: 2, push: 0.1 }
        steering.record(0, -STEER_FULL_LOCK_PX / 2)
        expect(steering.sample(1, curved)).toBeCloseTo(-(0.1 + 0.9 * 0.25))
        steering.center()
        expect(steering.sample(2, curved)).toBe(0)
    })

    test('steering key and output to left stick X combined with keys', () => {
        const pad = new VirtualPad(config({
            mouseMode: 'steering',
            mouse: { ...DEFAULT_MOUSE_SHAPE, curve: 1, push: 0 },
            bindings: { KeyC: ['SteerCenter'], KeyD: ['LeftStickRight'] },
        }))
        pad.mouseMove(STEER_FULL_LOCK_PX / 2, 500, 10)
        let state = pad.sample(20)
        expect(state.LeftThumbXAxis).toBeCloseTo(0.5)
        expect(state.RightThumbXAxis).toBe(0)
        expect(state.RightThumbYAxis).toBe(0)
        pad.keyDown('KeyD', 30)
        state = pad.sample(40)
        expect(state.LeftThumbXAxis).toBe(1)
        pad.keyDown('KeyC', 50)
        pad.keyUp('KeyD', 50)
        pad.keyUp('KeyC', 51)
        pad.sample(60)
        state = pad.sample(200)
        expect(state.LeftThumbXAxis).toBe(0)
    })
})

describe('Keyboard feel', () => {
    test('ramps ease out: >= 60 % within the first third of the ramp, ~95 % at the ramp time', () => {
        const pad = new VirtualPad(config({ feel: { ...DEFAULT_FEEL, stickRampMs: 150 } }))
        pad.keyDown('KeyD', 1000)
        expect(pad.sample(1000 + 50).LeftThumbXAxis).toBeGreaterThanOrEqual(0.6)
        expect(pad.sample(1000 + 150).LeftThumbXAxis).toBeGreaterThan(0.94)
    })

    test('ramp release is about twice as fast as the press', () => {
        const pad = new VirtualPad(config({ feel: { ...DEFAULT_FEEL, stickRampMs: 150 } }))
        pad.keyDown('KeyD', 0)
        pad.sample(10)
        pad.sample(1000)
        pad.keyUp('KeyD', 1000)
        const at25 = pad.sample(1025).LeftThumbXAxis
        // Press after 25 ms reaches 1 - e^-0.5 = 39 %; release after 25 ms leaves e^-1 = 37 % (63 % of the way back)
        expect(at25).toBeLessThan(0.4)
        expect(pad.sample(1200).LeftThumbXAxis).toBe(0)
    })

    test('ramp is frame-rate independent', () => {
        const levels: number[] = []
        for (const step of [4, 7, 16.7]) {
            const pad = new VirtualPad(config({ feel: { ...DEFAULT_FEEL, stickRampMs: 150 } }))
            pad.keyDown('KeyD', 0)
            let last = 0
            for (let t = step; t <= 60; t += step) {
                last = pad.sample(t).LeftThumbXAxis
            }
            levels.push(last)
            void last
        }
        // Read times differ (last read <= 60), compare at an exact time instead
        const exact = [4, 7, 16.7].map((step) => {
            const pad = new VirtualPad(config({ feel: { ...DEFAULT_FEEL, stickRampMs: 150 } }))
            pad.keyDown('KeyD', 0)
            for (let t = step; t < 60; t += step) {
                pad.sample(t)
            }
            return pad.sample(60).LeftThumbXAxis
        })
        expect(Math.max(...exact) - Math.min(...exact)).toBeLessThan(1e-9)
        expect(levels.length).toBe(3)
    })

    test('0 ms ramp is instant; racing throttle stays instant while steering eases', () => {
        const instant = new VirtualPad(config())
        instant.keyDown('KeyD', 0)
        expect(instant.sample(1).LeftThumbXAxis).toBe(1)

        const racing = new VirtualPad(config({
            bindings: { KeyW: ['RightTrigger'], KeyA: ['LeftStickLeft'] },
            feel: { ...DEFAULT_FEEL, stickRampMs: 150, triggerRampMs: 0 },
        }))
        racing.keyDown('KeyW', 0)
        racing.keyDown('KeyA', 0)
        const state = racing.sample(10)
        expect(state.RightTrigger).toBe(1)
        expect(state.LeftThumbXAxis).toBeGreaterThan(-0.5)
        expect(state.LeftThumbXAxis).toBeLessThan(0)
    })

    test('diagonal stays on the unit circle', () => {
        const pad = new VirtualPad(config())
        pad.keyDown('KeyW', 0)
        pad.keyDown('KeyD', 0)
        const state = pad.sample(1)
        expect(Math.hypot(state.LeftThumbXAxis, state.LeftThumbYAxis)).toBeCloseTo(1)
        expect(state.LeftThumbYAxis).toBeLessThan(0)
    })

    test('precision key scales sticks and triggers', () => {
        const pad = new VirtualPad(config({
            bindings: { CapsLock: ['Precision'], KeyE: ['RightTrigger'] },
            feel: { ...DEFAULT_FEEL, precisionPercent: 40 },
        }))
        pad.keyDown('KeyD', 0)
        pad.keyDown('KeyE', 0)
        pad.keyDown('CapsLock', 0)
        const state = pad.sample(1)
        expect(state.LeftThumbXAxis).toBeCloseTo(0.4)
        expect(state.RightTrigger).toBeCloseTo(0.4)
        expect(pad.lastInfo.precision).toBe(true)
    })

    test('combo: trigger/bumper first, the rest after the delay, all released together', () => {
        const pad = new VirtualPad(config({
            bindings: { KeyZ: ['LeftShoulder', 'A'] },
            feel: { ...DEFAULT_FEEL, comboDelayMs: 80 },
        }))
        pad.keyDown('KeyZ', 0)
        let state = pad.sample(10)
        expect(state.LeftShoulder).toBe(1)
        expect(state.A).toBe(0)
        state = pad.sample(80)
        expect(state.LeftShoulder).toBe(1)
        expect(state.A).toBe(1)
        pad.keyUp('KeyZ', 300)
        state = pad.sample(310)
        expect(state.LeftShoulder).toBe(0)
        expect(state.A).toBe(0)
    })

    test('combo: a quick tap still plays the whole combo', () => {
        const pad = new VirtualPad(config({
            bindings: { KeyZ: ['RightTrigger', 'X'] },
            feel: { ...DEFAULT_FEEL, comboDelayMs: 80 },
        }))
        pad.keyDown('KeyZ', 0)
        pad.keyUp('KeyZ', 5)
        const seen: PadState[] = []
        for (let t = 16; t <= 200; t += 16) {
            seen.push(pad.sample(t))
        }
        expect(seen.some((s) => s.RightTrigger === 1)).toBe(true)
        expect(seen.some((s) => s.X === 1)).toBe(true)
        const firstX = seen.findIndex((s) => s.X === 1)
        expect(seen[firstX].RightTrigger).toBe(1)
        expect(seen[seen.length - 1].X).toBe(0)
        expect(seen[seen.length - 1].RightTrigger).toBe(0)
    })

    test('combo delay 0: everything at once', () => {
        const pad = new VirtualPad(config({ bindings: { KeyZ: ['LeftShoulder', 'A'] }, feel: { ...DEFAULT_FEEL, comboDelayMs: 0 } }))
        pad.keyDown('KeyZ', 0)
        const state = pad.sample(1)
        expect(state.LeftShoulder).toBe(1)
        expect(state.A).toBe(1)
    })

    test('every press is seen: a tap between two reads appears once and lasts the minimum time', () => {
        const pad = new VirtualPad(config())
        pad.sample(0)
        pad.keyDown('Space', 3)
        pad.keyUp('Space', 6)
        expect(pad.sample(16).A).toBe(1)
        expect(pad.sample(32).A).toBe(1) // < 50 ms since the press
        expect(pad.sample(3 + MIN_PRESS_MS).A).toBe(0)
    })

    test('a tap is seen even when the next read comes late', () => {
        const pad = new VirtualPad(config())
        pad.keyDown('Space', 0)
        pad.keyUp('Space', 10)
        expect(pad.sample(500).A).toBe(1)
        expect(pad.sample(501).A).toBe(0)
    })

    test('holding is unaffected by the minimum press', () => {
        const pad = new VirtualPad(config())
        pad.keyDown('Space', 0)
        expect(pad.sample(10).A).toBe(1)
        pad.keyUp('Space', 300)
        expect(pad.sample(300).A).toBe(0)
    })

    test('wheel notch is a ~90 ms pulse', () => {
        const pad = new VirtualPad(config({ bindings: { WheelUp: ['RightShoulder'], WheelDown: ['LeftShoulder'] } }))
        pad.wheel(-120, 100)
        expect(pad.sample(101).RightShoulder).toBe(1)
        expect(pad.sample(100 + WHEEL_PULSE_MS - 1).RightShoulder).toBe(1)
        expect(pad.sample(100 + WHEEL_PULSE_MS).RightShoulder).toBe(0)
        pad.wheel(120, 300)
        expect(pad.sample(301).LeftShoulder).toBe(1)
    })

    test('mouse buttons bind like keys', () => {
        const pad = new VirtualPad(config({ bindings: { Mouse0: ['RightTrigger'], Mouse2: ['LeftTrigger'], Mouse1: ['RightThumb'] } }))
        pad.mouseButton(0, true, 0)
        pad.mouseButton(2, true, 0)
        pad.mouseButton(1, true, 0)
        const state = pad.sample(1)
        expect(state.RightTrigger).toBe(1)
        expect(state.LeftTrigger).toBe(1)
        expect(state.RightThumb).toBe(1)
    })

    test('releaseAll drops keys, mouse and steering', () => {
        const pad = new VirtualPad(config())
        pad.keyDown('Space', 0)
        pad.mouseMove(50, 0, 1)
        expect(pad.sample(2).A).toBe(1)
        pad.releaseAll(3)
        const state = pad.sample(4)
        expect(state).toEqual(neutralPadState())
    })

    test('preset change releases everything', () => {
        const pad = new VirtualPad(config())
        pad.keyDown('Space', 0)
        pad.sample(1)
        pad.setConfig({ bindings: { Space: ['B'] } }, 2)
        const state = pad.sample(3)
        expect(state.A).toBe(0)
        expect(state.B).toBe(0)
    })
})

describe('One controller: virtual + physical', () => {
    test('mouse adds to the physical right stick and clamps', () => {
        const pad = new VirtualPad(config({ mouse: { ...DEFAULT_MOUSE_SHAPE, smoothingMs: 0 } }))
        for (let t = 1; t <= 25; t++) {
            pad.mouseMove(2, 0, t)
        }
        const virtual = pad.sample(25)
        expect(virtual.RightThumbXAxis).toBeCloseTo(1)
        const physical = { ...neutralPadState(), RightThumbXAxis: 0.6, RightThumbYAxis: -0.3, A: 1, GamepadIndex: 0 }
        const merged = mergePadStates(physical, virtual)
        expect(merged.RightThumbXAxis).toBe(1)
        expect(merged.RightThumbYAxis).toBeCloseTo(-0.3)
        expect(merged.A).toBe(1)
        const opposite = mergePadStates({ ...physical, RightThumbXAxis: -0.5 }, virtual)
        expect(opposite.RightThumbXAxis).toBeCloseTo(0.5)
    })

    test('without a physical controller the virtual state is sent as controller 0', () => {
        const pad = new VirtualPad(config())
        pad.keyDown('Space', 0)
        const merged = mergePadStates(undefined, pad.sample(1))
        expect(merged.GamepadIndex).toBe(0)
        expect(merged.A).toBe(1)
    })
})

describe('Bindings sanitize', () => {
    test('drops unknown controls, bad codes and duplicates', () => {
        const result = sanitizeBindings({
            KeyA: ['A', 'A', 'Bogus'],
            'bad code': ['B'],
            Space: 'X',
            __proto__: ['Y'],
            Mouse0: [],
        } as any)
        expect(result).toEqual({ KeyA: ['A'], Space: ['X'] })
    })
})
