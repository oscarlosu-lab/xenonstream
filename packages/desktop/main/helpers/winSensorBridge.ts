import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import type { EventEmitter } from 'node:events'

export type NativeGyroPayload =
    | { type: 'ready'; model: string; apartment?: string; minGyroMs?: number }
    | { type: 'unavailable'; reason: string }
    | { type: 'diag'; hz: number; rebinds: number; nullCount: number; lastErr?: string }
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
const RESTART_BACKOFF_MS = 1_500
const WATCHDOG_SILENCE_MS = 3_500
const MEAN_GRAVITY = 9.80665

// Static zero-dependency Windows WinRT poller using PowerShell 5.1 (-MTA) built into every Windows 10/11 PC.
// Runs in Multi-Threaded Apartment (MTA) with AboveNormal priority and a drift-free Stopwatch + Thread.Sleep
// 10 ms pacer (eliminating STA + Start-Sleep ~38 ms jitter) and auto-rebinds stale/null COM sensor handles
// after Modern Standby, Armoury Crate profile switches, or Bosch BMI323 driver hiccups.
const WINRT_SENSOR_SCRIPT = [
    '$ErrorActionPreference = "Stop"',
    'try { [System.Threading.Thread]::CurrentThread.Priority = [System.Threading.ThreadPriority]::AboveNormal } catch {}',
    '$apt = [string][System.Threading.Thread]::CurrentThread.GetApartmentState()',
    '[Windows.Devices.Sensors.Gyrometer, Windows.Devices.Sensors, ContentType=WindowsRuntime] | Out-Null',
    '[Windows.Devices.Sensors.Accelerometer, Windows.Devices.Sensors, ContentType=WindowsRuntime] | Out-Null',
    'function Bind-XenonSensors {',
    '  $gObj = $null; $aObj = $null; $gMinVal = 8',
    '  try { $gObj = [Windows.Devices.Sensors.Gyrometer]::GetDefault() } catch { $gObj = $null }',
    '  if ($null -ne $gObj) {',
    '    try {',
    '      $gMinVal = [int]$gObj.MinimumReportInterval',
    '      if ($gMinVal -lt 8) { $gMinVal = 8 }',
    '      if ($gMinVal -gt 16) { $gMinVal = 16 }',
    '      $gObj.ReportInterval = [uint32]$gMinVal',
    '    } catch {}',
    '  }',
    '  try { $aObj = [Windows.Devices.Sensors.Accelerometer]::GetDefault() } catch { $aObj = $null }',
    '  if ($null -ne $aObj) {',
    '    try {',
    '      $aMinVal = [int]$aObj.MinimumReportInterval',
    '      if ($aMinVal -lt 10) { $aMinVal = 10 }',
    '      if ($aMinVal -gt 16) { $aMinVal = 16 }',
    '      $aObj.ReportInterval = [uint32]$aMinVal',
    '    } catch {}',
    '  }',
    '  return @{ g = $gObj; a = $aObj; gMin = $gMinVal }',
    '}',
    'function Release-XenonSensors($s) {',
    '  if ($null -eq $s) { return }',
    '  if ($null -ne $s.g) { try { $s.g.ReportInterval = [uint32]0 } catch {} }',
    '  if ($null -ne $s.a) { try { $s.a.ReportInterval = [uint32]0 } catch {} }',
    '}',
    '$s = Bind-XenonSensors',
    'if ($null -eq $s.g) { [Console]::Out.WriteLine("NO_SENSOR"); [Console]::Out.Flush(); exit 0 }',
    '$m = ""',
    'try { $m = [string](Get-ItemProperty "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\SystemInformation" -ErrorAction SilentlyContinue).SystemProductName } catch { $m = "" }',
    '$m = ($m -replace "[\\r\\n|]+", " ").Trim()',
    '$inv = [System.Globalization.CultureInfo]::InvariantCulture',
    '$gConst = -9.80665',
    '[Console]::Out.WriteLine([string]::Format($inv, "READY|{0}|{1}|{2}", $m, $apt, $s.gMin))',
    '[Console]::Out.Flush()',
    '$sw = [System.Diagnostics.Stopwatch]::StartNew()',
    '$nextTick = 0.0',
    '$diagTick = 0.0',
    '$samplesInSec = 0',
    '$nullStreak = 0',
    '$rebinds = 0',
    '$lastErr = ""',
    '$prevLoop = 0.0',
    '$lastReadingTs = ""',
    '$frozenTicks = 0',
    'try {',
    '  while ($true) {',
    '    $now = $sw.Elapsed.TotalMilliseconds',
    '    if (($now - $prevLoop) -gt 2000.0 -and $prevLoop -gt 0.0) {',
    '      Release-XenonSensors $s',
    '      Start-Sleep -Milliseconds 250',
    '      $s = Bind-XenonSensors',
    '      $rebinds += 1',
    '      $nullStreak = 0',
    '      $nextTick = $sw.Elapsed.TotalMilliseconds',
    '      $prevLoop = $nextTick',
    '      continue',
    '    }',
    '    $prevLoop = $now',
    '    if ($null -eq $s.g) {',
    '      $s = Bind-XenonSensors',
    '      $rebinds += 1',
    '      if ($null -eq $s.g) { Start-Sleep -Milliseconds 250; continue }',
    '    }',
    '    $gr = $null',
    '    try { $gr = $s.g.GetCurrentReading() } catch { $lastErr = ($_.Exception.Message -replace "[\\r\\n|]+", " "); $gr = $null; $nullStreak += 10 }',
    '    if ($null -ne $gr) {',
    '      $nullStreak = 0',
    '      $tsKey = ""',
    '      try { $tsKey = [string]$gr.Timestamp.UtcTicks } catch { $tsKey = "" }',
    '      $magSum = [Math]::Abs($gr.AngularVelocityX) + [Math]::Abs($gr.AngularVelocityY) + [Math]::Abs($gr.AngularVelocityZ)',
    '      if ($tsKey -ne "" -and $tsKey -eq $lastReadingTs -and $magSum -gt 1.5) {',
    '        $frozenTicks += 1',
    '      } else {',
    '        $lastReadingTs = $tsKey',
    '        $frozenTicks = 0',
    '      }',
    '      if ($frozenTicks -ge 200) {',
    '        Release-XenonSensors $s',
    '        Start-Sleep -Milliseconds 150',
    '        $s = Bind-XenonSensors',
    '        $rebinds += 1',
    '        $frozenTicks = 0',
    '        $lastReadingTs = ""',
    '        continue',
    '      }',
    '      $ax = 0.0; $ay = 0.0; $az = 0.0; $hasA = 0',
    '      if ($null -ne $s.a) {',
    '        try {',
    '          $ar = $s.a.GetCurrentReading()',
    '          if ($null -ne $ar) { $ax = $ar.AccelerationX * $gConst; $ay = $ar.AccelerationY * $gConst; $az = $ar.AccelerationZ * $gConst; $hasA = 1 }',
    '        } catch {}',
    '      }',
    '      $line = [string]::Format($inv, "S|{0:F3}|{1:F3}|{2:F3}|{3:F3}|{4:F3}|{5:F3}|{6}", $gr.AngularVelocityX, $gr.AngularVelocityY, $gr.AngularVelocityZ, $ax, $ay, $az, $hasA)',
    '      [Console]::Out.WriteLine($line)',
    '      [Console]::Out.Flush()',
    '      $samplesInSec += 1',
    '    } else {',
    '      $nullStreak += 1',
    '      if ($nullStreak -ge 30) {',
    '        Release-XenonSensors $s',
    '        Start-Sleep -Milliseconds 150',
    '        $s = Bind-XenonSensors',
    '        $rebinds += 1',
    '        $nullStreak = 0',
    '      }',
    '    }',
    '    if (($sw.Elapsed.TotalMilliseconds - $diagTick) -ge 1000.0) {',
    '      $diagLine = [string]::Format($inv, "D|{0}|{1}|{2}|{3}", $samplesInSec, $rebinds, $nullStreak, $lastErr)',
    '      [Console]::Out.WriteLine($diagLine)',
    '      [Console]::Out.Flush()',
    '      $samplesInSec = 0',
    '      $diagTick = $sw.Elapsed.TotalMilliseconds',
    '      $lastErr = ""',
    '    }',
    '    $nextTick += 10.0',
    '    $rem = [int]($nextTick - $sw.Elapsed.TotalMilliseconds)',
    '    if ($rem -lt -50) { $nextTick = $sw.Elapsed.TotalMilliseconds; $rem = 0 }',
    '    if ($rem -gt 0) { [System.Threading.Thread]::Sleep($rem) }',
    '  }',
    '} finally {',
    '  Release-XenonSensors $s',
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
        const parts = line.split('|')
        const model = (parts[1] ?? '').trim()
        const apartment = (parts[2] ?? '').trim() || undefined
        const parsedMin = parts[3] !== undefined ? Number(parts[3]) : NaN
        const minGyroMs = Number.isFinite(parsedMin) ? parsedMin : undefined
        return {
            type: 'ready',
            model,
            ...(apartment ? { apartment } : {}),
            ...(minGyroMs !== undefined ? { minGyroMs } : {}),
        }
    }
    if (line.startsWith('D|')) {
        const parts = line.split('|')
        const hz = Number(parts[1])
        const rebinds = Number(parts[2])
        const nullCount = Number(parts[3])
        const lastErr = (parts.slice(4).join('|') ?? '').trim() || undefined
        if (!Number.isFinite(hz) || !Number.isFinite(rebinds) || !Number.isFinite(nullCount)) {
            return null
        }
        return {
            type: 'diag',
            hz,
            rebinds,
            nullCount,
            ...(lastErr ? { lastErr } : {}),
        }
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
    private subscribers = new Map<NativeGyroSubscriber, { count: number; onDestroyed: () => void }>()
    private model = ''
    private unavailableUntilMs = 0
    private active = false
    private lastSampleAtMs = 0
    private restartTimer: ReturnType<typeof setTimeout> | null = null
    private watchdogTimer: ReturnType<typeof setInterval> | null = null
    private noSensorReported = false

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
        const existing = this.subscribers.get(subscriber)
        if (existing) {
            existing.count += 1
        } else {
            const onDestroyed = () => {
                this.removeSubscriber(subscriber)
            }
            subscriber.once('destroyed', onDestroyed)
            this.subscribers.set(subscriber, { count: 1, onDestroyed })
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
        const entry = this.subscribers.get(subscriber)
        if (!entry) {
            return
        }
        entry.count -= 1
        if (entry.count <= 0) {
            subscriber.removeListener('destroyed', entry.onDestroyed)
            this.subscribers.delete(subscriber)
        }
        if (this.subscribers.size === 0) {
            this.stopProcess()
        }
    }

    private removeSubscriber(subscriber: NativeGyroSubscriber): void {
        const entry = this.subscribers.get(subscriber)
        if (entry) {
            subscriber.removeListener('destroyed', entry.onDestroyed)
            this.subscribers.delete(subscriber)
        }
        if (this.subscribers.size === 0) {
            this.stopProcess()
        }
    }

    dispose(): void {
        for (const [sub, entry] of this.subscribers.entries()) {
            sub.removeListener('destroyed', entry.onDestroyed)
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
                this.removeSubscriber(sub)
                continue
            }
            this.sendTo(sub, payload)
        }
    }

    private clearTimers(): void {
        if (this.restartTimer !== null) {
            clearTimeout(this.restartTimer)
            this.restartTimer = null
        }
        if (this.watchdogTimer !== null) {
            clearInterval(this.watchdogTimer)
            this.watchdogTimer = null
        }
    }

    private scheduleRestart(): void {
        if (this.restartTimer !== null || this.subscribers.size === 0 || this.noSensorReported) {
            return
        }
        this.restartTimer = setTimeout(() => {
            this.restartTimer = null
            if (this.subscribers.size > 0 && !this.child && this.nowFn() >= this.unavailableUntilMs) {
                this.startProcess()
            }
        }, RESTART_BACKOFF_MS)
    }

    private startProcess(): void {
        this.clearTimers()
        this.noSensorReported = false
        try {
            const child = this.spawnFn(
                'powershell.exe',
                ['-MTA', '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', WINRT_SENSOR_SCRIPT],
                { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
            )
            this.child = child
            this.stdoutBuffer = ''
            this.active = false
            this.lastSampleAtMs = this.nowFn()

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
                            this.lastSampleAtMs = this.nowFn()
                        } else if (parsed.type === 'sample') {
                            this.active = true
                            this.lastSampleAtMs = this.nowFn()
                        } else if (parsed.type === 'unavailable') {
                            this.active = false
                            this.noSensorReported = true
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
                    this.clearTimers()
                    this.child = null
                    this.active = false
                    this.unavailableUntilMs = this.nowFn() + UNAVAILABLE_CACHE_MS
                    this.broadcast({ type: 'unavailable', reason: 'spawn_error' })
                }
            }
            const onExit = () => {
                if (this.child === child) {
                    this.cleanupChildListeners()
                    this.clearTimers()
                    this.child = null
                    this.active = false
                    // Unexpected exit while subscribers are still listening: auto-restart with backoff.
                    if (!this.noSensorReported && this.subscribers.size > 0) {
                        this.scheduleRestart()
                    }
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

            // Watchdog: if the PowerShell WinRT worker goes silent for >3.5 s while subscribed, restart it.
            this.watchdogTimer = setInterval(() => {
                if (this.subscribers.size === 0 || !this.child || this.noSensorReported) {
                    return
                }
                if ((this.nowFn() - this.lastSampleAtMs) > WATCHDOG_SILENCE_MS) {
                    this.stopProcess()
                    this.scheduleRestart()
                }
            }, 1500)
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
        this.clearTimers()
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
