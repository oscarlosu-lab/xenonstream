import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import type { EventEmitter } from 'node:events'

export type NativeGyroPayload =
    | { type: 'ready'; model: string }
    | { type: 'unavailable'; reason: string }
    | {
        type: 'sample'
        gx: number
        gy: number
        gz: number
        ax: number
        ay: number
        az: number
        hasAccel: boolean
        ts: number
    }

export interface NativeGyroSubscriber extends EventEmitter {
    isDestroyed(): boolean
    send(channel: string, payload: NativeGyroPayload): void
}

export interface WinSensorBridgeStatus {
    supported: boolean
    active: boolean
    model: string
}

export const NATIVE_GYRO_CHANNEL = 'xenonstream:native-gyro'
const UNAVAILABLE_CACHE_MS = 30_000
const MEAN_GRAVITY = 9.80665

// Static zero-dependency Windows WinRT poller using PowerShell 5.1 built into every Windows 10/11 PC.
// No shell interpolation and no native addon needed; polls GetCurrentReading() synchronously to avoid
// WinRT ReadingChanged stalls and Chromium ON_CHANGE shared-memory freezes.
const WINRT_SENSOR_SCRIPT = [
    '$ErrorActionPreference = "Stop"',
    '[Windows.Devices.Sensors.Gyrometer, Windows.Devices.Sensors, ContentType=WindowsRuntime] | Out-Null',
    '[Windows.Devices.Sensors.Accelerometer, Windows.Devices.Sensors, ContentType=WindowsRuntime] | Out-Null',
    '$g = [Windows.Devices.Sensors.Gyrometer]::GetDefault()',
    'if ($null -eq $g) { [Console]::Out.WriteLine("NO_SENSOR"); exit 0 }',
    '$a = [Windows.Devices.Sensors.Accelerometer]::GetDefault()',
    '$m = ""',
    'try { $m = [string](Get-ItemProperty "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\SystemInformation" -ErrorAction SilentlyContinue).SystemProductName } catch { $m = "" }',
    '$m = ($m -replace "[\\r\\n|]+", " ").Trim()',
    '$gMin = [int]$g.MinimumReportInterval; if ($gMin -lt 8) { $gMin = 8 }',
    '$g.ReportInterval = [uint32]$gMin',
    'if ($null -ne $a) { $aMin = [int]$a.MinimumReportInterval; if ($aMin -lt 16) { $aMin = 16 }; $a.ReportInterval = [uint32]$aMin }',
    '$inv = [System.Globalization.CultureInfo]::InvariantCulture',
    '$hasA = if ($null -ne $a) { 1 } else { 0 }',
    '$gConst = -9.80665',
    '[Console]::Out.WriteLine("READY|" + $m)',
    '[Console]::Out.Flush()',
    'try {',
    '  while ($true) {',
    '    $gr = $g.GetCurrentReading()',
    '    if ($null -ne $gr) {',
    '      $ax = 0.0; $ay = 0.0; $az = 0.0',
    '      if ($null -ne $a) {',
    '        $ar = $a.GetCurrentReading()',
    '        if ($null -ne $ar) { $ax = $ar.AccelerationX * $gConst; $ay = $ar.AccelerationY * $gConst; $az = $ar.AccelerationZ * $gConst }',
    '      }',
    '      $line = [string]::Format($inv, "S|{0:F3}|{1:F3}|{2:F3}|{3:F3}|{4:F3}|{5:F3}|{6}", $gr.AngularVelocityX, $gr.AngularVelocityY, $gr.AngularVelocityZ, $ax, $ay, $az, $hasA)',
    '      [Console]::Out.WriteLine($line)',
    '      [Console]::Out.Flush()',
    '    }',
    '    Start-Sleep -Milliseconds 10',
    '  }',
    '} finally {',
    '  try { $g.ReportInterval = [uint32]0 } catch {}',
    '  if ($null -ne $a) { try { $a.ReportInterval = [uint32]0 } catch {} }',
    '}',
].join('\n')

export function parseWinRtSensorLine(rawLine: string, nowMs = Date.now()): NativeGyroPayload | null {
    const line = rawLine.trim()
    if (!line) {
        return null
    }
    if (line === 'NO_SENSOR') {
        return { type: 'unavailable', reason: 'no_sensor' }
    }
    if (line.startsWith('READY|')) {
        return { type: 'ready', model: line.slice(6).trim() }
    }
    if (!line.startsWith('S|')) {
        return null
    }
    const parts = line.split('|')
    if (parts.length < 8) {
        return null
    }
    const gx = Number(parts[1])
    const gy = Number(parts[2])
    const gz = Number(parts[3])
    const ax = Number(parts[4])
    const ay = Number(parts[5])
    const az = Number(parts[6])
    if (
        !Number.isFinite(gx)
        || !Number.isFinite(gy)
        || !Number.isFinite(gz)
        || !Number.isFinite(ax)
        || !Number.isFinite(ay)
        || !Number.isFinite(az)
    ) {
        return null
    }
    return {
        type: 'sample',
        gx,
        gy,
        gz,
        ax,
        ay,
        az,
        hasAccel: parts[7] === '1',
        ts: nowMs,
    }
}

export interface SpawnLike {
    stdout: EventEmitter | null
    on(event: string, listener: (...args: any[]) => void): this
    removeListener?(event: string, listener: (...args: any[]) => void): this
    kill(signal?: NodeJS.Signals | number): boolean
}

export interface WinSensorBridgeOptions {
    platform?: NodeJS.Platform
    spawnFn?: (command: string, args: string[], options: Record<string, unknown>) => SpawnLike
    nowFn?: () => number
}

export { MEAN_GRAVITY }

export class WinSensorBridge {
    private readonly platform: NodeJS.Platform
    private readonly spawnFn: (command: string, args: string[], options: Record<string, unknown>) => SpawnLike
    private readonly nowFn: () => number

    private child: SpawnLike | null = null
    private childCleanup: (() => void) | null = null
    private stdoutBuffer = ''
    private subscribers = new Map<NativeGyroSubscriber, () => void>()
    private model = ''
    private unavailableUntilMs = 0
    private active = false

    constructor(options: WinSensorBridgeOptions = {}) {
        this.platform = options.platform ?? process.platform
        this.spawnFn = options.spawnFn ?? ((cmd, args, opts) => spawn(cmd, args, opts as any) as unknown as ChildProcessWithoutNullStreams)
        this.nowFn = options.nowFn ?? (() => Date.now())
    }

    subscribe(subscriber: NativeGyroSubscriber): WinSensorBridgeStatus {
        if (this.platform !== 'win32') {
            return { supported: false, active: false, model: '' }
        }
        if (subscriber.isDestroyed()) {
            return { supported: true, active: this.active, model: this.model }
        }
        if (!this.subscribers.has(subscriber)) {
            const onDestroyed = () => {
                this.unsubscribe(subscriber)
            }
            subscriber.once('destroyed', onDestroyed)
            this.subscribers.set(subscriber, onDestroyed)
        }
        if (this.nowFn() < this.unavailableUntilMs) {
            this.sendTo(subscriber, { type: 'unavailable', reason: 'cached_unavailable' })
            return { supported: false, active: false, model: this.model }
        }
        if (!this.child) {
            this.startProcess()
        } else if (this.active) {
            this.sendTo(subscriber, { type: 'ready', model: this.model })
        }
        return { supported: true, active: this.active, model: this.model }
    }

    unsubscribe(subscriber: NativeGyroSubscriber): void {
        const listener = this.subscribers.get(subscriber)
        if (listener) {
            subscriber.removeListener('destroyed', listener)
            this.subscribers.delete(subscriber)
        }
        if (this.subscribers.size === 0) {
            this.stopProcess()
        }
    }

    dispose(): void {
        for (const [sub, listener] of this.subscribers.entries()) {
            sub.removeListener('destroyed', listener)
        }
        this.subscribers.clear()
        this.stopProcess()
    }

    getStatus(): WinSensorBridgeStatus {
        return {
            supported: this.platform === 'win32' && this.nowFn() >= this.unavailableUntilMs,
            active: this.active,
            model: this.model,
        }
    }

    private sendTo(subscriber: NativeGyroSubscriber, payload: NativeGyroPayload): void {
        if (!subscriber.isDestroyed()) {
            subscriber.send(NATIVE_GYRO_CHANNEL, payload)
        }
    }

    private broadcast(payload: NativeGyroPayload): void {
        for (const sub of Array.from(this.subscribers.keys())) {
            if (sub.isDestroyed()) {
                this.unsubscribe(sub)
                continue
            }
            this.sendTo(sub, payload)
        }
    }

    private startProcess(): void {
        try {
            const child = this.spawnFn(
                'powershell.exe',
                ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', WINRT_SENSOR_SCRIPT],
                { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
            )
            this.child = child
            this.stdoutBuffer = ''
            this.active = false

            const onData = (chunk: Buffer | string) => {
                this.stdoutBuffer += chunk.toString()
                let newlineIdx = this.stdoutBuffer.indexOf('\n')
                while (newlineIdx !== -1) {
                    const line = this.stdoutBuffer.slice(0, newlineIdx)
                    this.stdoutBuffer = this.stdoutBuffer.slice(newlineIdx + 1)
                    const parsed = parseWinRtSensorLine(line, this.nowFn())
                    if (parsed) {
                        if (parsed.type === 'ready') {
                            this.active = true
                            this.model = parsed.model
                        } else if (parsed.type === 'unavailable') {
                            this.active = false
                            this.unavailableUntilMs = this.nowFn() + UNAVAILABLE_CACHE_MS
                        }
                        this.broadcast(parsed)
                    }
                    newlineIdx = this.stdoutBuffer.indexOf('\n')
                }
            }

            const onError = () => {
                if (this.child === child) {
                    this.cleanupChildListeners()
                    this.child = null
                    this.active = false
                    this.unavailableUntilMs = this.nowFn() + UNAVAILABLE_CACHE_MS
                    this.broadcast({ type: 'unavailable', reason: 'spawn_error' })
                }
            }
            const onExit = () => {
                if (this.child === child) {
                    this.cleanupChildListeners()
                    this.child = null
                    this.active = false
                }
            }

            child.stdout?.on('data', onData)
            child.on('error', onError)
            child.on('exit', onExit)
            this.childCleanup = () => {
                child.stdout?.removeListener('data', onData)
                child.removeListener?.('error', onError)
                child.removeListener?.('exit', onExit)
            }
        } catch {
            this.child = null
            this.active = false
            this.unavailableUntilMs = this.nowFn() + UNAVAILABLE_CACHE_MS
            this.broadcast({ type: 'unavailable', reason: 'spawn_failed' })
        }
    }

    private cleanupChildListeners(): void {
        if (this.childCleanup) {
            this.childCleanup()
            this.childCleanup = null
        }
    }

    private stopProcess(): void {
        this.cleanupChildListeners()
        const proc = this.child
        this.child = null
        this.active = false
        this.stdoutBuffer = ''
        if (proc) {
            try {
                proc.kill()
            } catch {
                // Ignore kill errors if process already exited
            }
        }
    }
}
