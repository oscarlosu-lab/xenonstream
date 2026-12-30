import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import type { EventEmitter } from 'node:events'

export type NativeGyroPayload =
    | {
        type: 'ready'
        model: string
        apartment?: string
        minGyroMs?: number
        actualGyroMs?: number
        hasAccelDevice?: boolean
        minAccelMs?: number
        actualAccelMs?: number
        deliveryMode?: string
    }
    | { type: 'unavailable'; reason: string }
    | { type: 'error'; reason: string }
    | { type: 'rebind'; reason: string }
    | { type: 'worker_exit'; code?: number | null }
    | { type: 'worker_restart' }
    | { type: 'power'; state: 'suspend' | 'resume' }
    | { type: 'diag'; hz: number; freshHz?: number; rebinds: number; nullCount: number; lastErr?: string }
    | {
        type: 'sample'
        gx: number
        gy: number
        gz: number
        ax: number
        ay: number
        az: number
        hasAccel: boolean
        sensorTs?: string
        isNew?: boolean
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
const WATCHDOG_SILENCE_MS = 5_000
const MAX_TRANSIENT_NO_SENSOR_RETRIES = 3
const MEAN_GRAVITY = 9.80665

// Static zero-dependency Windows WinRT listener using PowerShell 5.1 (-MTA) built into every Windows 10/11 PC.
// Runs in Multi-Threaded Apartment (MTA) with AboveNormal priority, zeroed ReportThreshold/ReportLatency,
// and lock-free CLR Expression.Lambda ReadingChanged delegates + AutoResetEvent keepalive (50 Hz) so Bosch BMI323
// sensors never stall or block on synchronous GetCurrentReading() calls during stillness or mode switches.
const WINRT_SENSOR_SCRIPT = [
    '$ErrorActionPreference = "Stop"',
    'try { [System.Threading.Thread]::CurrentThread.Priority = [System.Threading.ThreadPriority]::AboveNormal } catch {}',
    '$apt = [string][System.Threading.Thread]::CurrentThread.GetApartmentState()',
    '[Windows.Devices.Sensors.Gyrometer, Windows.Devices.Sensors, ContentType=WindowsRuntime] | Out-Null',
    '[Windows.Devices.Sensors.GyrometerReadingChangedEventArgs, Windows.Devices.Sensors, ContentType=WindowsRuntime] | Out-Null',
    '[Windows.Devices.Sensors.Accelerometer, Windows.Devices.Sensors, ContentType=WindowsRuntime] | Out-Null',
    '[Windows.Devices.Sensors.AccelerometerReadingChangedEventArgs, Windows.Devices.Sensors, ContentType=WindowsRuntime] | Out-Null',
    'function New-WinRtReadingDelegate($sensorType, $argsType, $slot, $wakeEvent) {',
    '  $ht = $sensorType.GetEvent("ReadingChanged").EventHandlerType',
    '  $pS = [System.Linq.Expressions.Expression]::Parameter($sensorType, "s")',
    '  $pE = [System.Linq.Expressions.Expression]::Parameter($argsType, "e")',
    '  $getR = [System.Linq.Expressions.Expression]::Property($pE, "Reading")',
    '  $store = [System.Linq.Expressions.Expression]::Assign(',
    '    [System.Linq.Expressions.Expression]::ArrayAccess([System.Linq.Expressions.Expression]::Constant($slot), [System.Linq.Expressions.Expression]::Constant(0)),',
    '    [System.Linq.Expressions.Expression]::Convert($getR, [object])',
    '  )',
    '  $exprs = [System.Collections.Generic.List[System.Linq.Expressions.Expression]]::new()',
    '  $exprs.Add($store)',
    '  if ($null -ne $wakeEvent) {',
    '    $setM = [System.Threading.AutoResetEvent].GetMethod("Set")',
    '    $exprs.Add([System.Linq.Expressions.Expression]::Call([System.Linq.Expressions.Expression]::Constant($wakeEvent), $setM))',
    '  }',
    '  $body = [System.Linq.Expressions.Expression]::Block([void], $exprs)',
    '  $pars = [System.Linq.Expressions.ParameterExpression[]]@($pS, $pE)',
    '  return [System.Linq.Expressions.Expression]::Lambda($ht, $body, $pars).Compile()',
    '}',
    '$gSlot = New-Object "object[]" 1',
    '$aSlot = New-Object "object[]" 1',
    '$wake = New-Object System.Threading.AutoResetEvent $false',
    '$gDel = $null; $aDel = $null',
    'try { $gDel = New-WinRtReadingDelegate ([Windows.Devices.Sensors.Gyrometer]) ([Windows.Devices.Sensors.GyrometerReadingChangedEventArgs]) $gSlot $wake } catch { $gDel = $null }',
    'try { $aDel = New-WinRtReadingDelegate ([Windows.Devices.Sensors.Accelerometer]) ([Windows.Devices.Sensors.AccelerometerReadingChangedEventArgs]) $aSlot $null } catch { $aDel = $null }',
    'function Bind-XenonSensors {',
    '  $gObj = $null; $aObj = $null; $gMinVal = 8; $gActVal = 0; $aMinVal = 0; $aActVal = 0',
    '  $gTok = $null; $aTok = $null; $hasGTok = $false; $hasATok = $false; $thZeroed = 0',
    '  $gSlot[0] = $null; $aSlot[0] = $null',
    '  try { $gObj = [Windows.Devices.Sensors.Gyrometer]::GetDefault() } catch { $gObj = $null }',
    '  if ($null -ne $gObj) {',
    '    try {',
    '      $gMinVal = [int]$gObj.MinimumReportInterval',
    '      if ($gMinVal -lt 8) { $gMinVal = 8 }',
    '      if ($gMinVal -gt 16) { $gMinVal = 16 }',
    '      $gObj.ReportInterval = [uint32]$gMinVal',
    '      $gActVal = [int]$gObj.ReportInterval',
    '    } catch {}',
    '    try { $gObj.ReportLatency = [uint32]0 } catch {}',
    '    try {',
    '      $th = $gObj.ReportThreshold',
    '      if ($null -ne $th) {',
    '        $th.XAxisInDegreesPerSecond = 0.0',
    '        $th.YAxisInDegreesPerSecond = 0.0',
    '        $th.ZAxisInDegreesPerSecond = 0.0',
    '        $thZeroed = 1',
    '      }',
    '    } catch {}',
    '    if ($null -ne $gDel) {',
    '      try { $gTok = $gObj.add_ReadingChanged($gDel); $hasGTok = $true } catch { $hasGTok = $false }',
    '    }',
    '    if ($hasGTok) {',
    '      try { $gSlot[0] = $gObj.GetCurrentReading() } catch {}',
    '    }',
    '  }',
    '  try { $aObj = [Windows.Devices.Sensors.Accelerometer]::GetDefault() } catch { $aObj = $null }',
    '  if ($null -ne $aObj) {',
    '    try {',
    '      $aMinVal = [int]$aObj.MinimumReportInterval',
    '      if ($aMinVal -lt 10) { $aMinVal = 10 }',
    '      if ($aMinVal -gt 16) { $aMinVal = 16 }',
    '      $aObj.ReportInterval = [uint32]$aMinVal',
    '      $aActVal = [int]$aObj.ReportInterval',
    '    } catch {}',
    '    try { $aObj.ReportLatency = [uint32]0 } catch {}',
    '    try {',
    '      $ath = $aObj.ReportThreshold',
    '      if ($null -ne $ath) {',
    '        $ath.XAxisInGForce = 0.0',
    '        $ath.YAxisInGForce = 0.0',
    '        $ath.ZAxisInGForce = 0.0',
    '      }',
    '    } catch {}',
    '    if ($null -ne $aDel) {',
    '      try { $aTok = $aObj.add_ReadingChanged($aDel); $hasATok = $true } catch { $hasATok = $false }',
    '    }',
    '  }',
    '  $mode = if ($hasGTok) { if ($thZeroed -eq 1) { "ev_th0" } else { "ev" } } else { "poll" }',
    '  return @{ g = $gObj; a = $aObj; gTok = $gTok; aTok = $aTok; hasGTok = $hasGTok; hasATok = $hasATok; mode = $mode; gMin = $gMinVal; gAct = $gActVal; aMin = $aMinVal; aAct = $aActVal; hasA = if ($null -ne $aObj) { 1 } else { 0 } }',
    '}',
    'function Release-XenonSensors($s) {',
    '  if ($null -eq $s) { return }',
    '  if ($null -ne $s.g) {',
    '    if ($s.hasGTok) { try { $s.g.remove_ReadingChanged($s.gTok) } catch {} }',
    '    try { $s.g.ReportInterval = [uint32]0 } catch {}',
    '  }',
    '  if ($null -ne $s.a) {',
    '    if ($s.hasATok) { try { $s.a.remove_ReadingChanged($s.aTok) } catch {} }',
    '    try { $s.a.ReportInterval = [uint32]0 } catch {}',
    '  }',
    '}',
    '$s = Bind-XenonSensors',
    'if ($null -eq $s.g) { [Console]::Out.WriteLine("NO_SENSOR"); [Console]::Out.Flush(); try { $wake.Dispose() } catch {}; exit 0 }',
    '$m = ""',
    'try { $m = [string](Get-ItemProperty "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\SystemInformation" -ErrorAction SilentlyContinue).SystemProductName } catch { $m = "" }',
    '$m = ($m -replace "[\\r\\n|]+", " ").Trim()',
    '$inv = [System.Globalization.CultureInfo]::InvariantCulture',
    '$gConst = -9.80665',
    '[Console]::Out.WriteLine([string]::Format($inv, "READY|{0}|{1}|{2}|{3}|{4}|{5}|{6}|{7}", $m, $apt, $s.gMin, $s.gAct, $s.hasA, $s.aMin, $s.aAct, $s.mode))',
    '[Console]::Out.Flush()',
    '$sw = [System.Diagnostics.Stopwatch]::StartNew()',
    '$nextTick = 0.0',
    '$diagTick = 0.0',
    '$samplesInSec = 0',
    '$freshInSec = 0',
    '$lastEmittedTs = ""',
    '$lastFreshAtMs = 0.0',
    '$nullStreak = 0',
    '$rebinds = 0',
    '$lastErr = ""',
    '$prevLoop = 0.0',
    '$lastReadingTs = ""',
    '$frozenTicks = 0',
    'try {',
    '  while ($true) {',
    '    if ($null -eq $s.g) {',
    '      Release-XenonSensors $s',
    '      $s = Bind-XenonSensors',
    '      $rebinds += 1',
    '      if ($null -eq $s.g) { Start-Sleep -Milliseconds 250; continue }',
    '    }',
    '    if ($s.hasGTok) {',
    '      $signaled = $wake.WaitOne(20)',
    '      $now = $sw.Elapsed.TotalMilliseconds',
    '      if (($now - $prevLoop) -gt 2000.0 -and $prevLoop -gt 0.0) {',
    '        [Console]::Out.WriteLine("R|wake_jump")',
    '        [Console]::Out.Flush()',
    '        Release-XenonSensors $s',
    '        Start-Sleep -Milliseconds 250',
    '        $s = Bind-XenonSensors',
    '        $rebinds += 1',
    '        $nullStreak = 0',
    '        $lastEmittedTs = ""',
    '        $lastFreshAtMs = $sw.Elapsed.TotalMilliseconds',
    '        $prevLoop = $lastFreshAtMs',
    '        continue',
    '      }',
    '      $prevLoop = $now',
    '      $gr = $gSlot[0]',
    '      if ($null -ne $gr) {',
    '        $nullStreak = 0',
    '        $gx = [double]$gr.AngularVelocityX',
    '        $gy = [double]$gr.AngularVelocityY',
    '        $gz = [double]$gr.AngularVelocityZ',
    '        $tsKey = ""',
    '        try { $tsKey = [string]$gr.Timestamp.UtcTicks } catch { $tsKey = "" }',
    '        $isFresh = 0',
    '        if (($tsKey -ne "" -and $tsKey -ne $lastEmittedTs) -or ($tsKey -eq "" -and $signaled)) {',
    '          $isFresh = 1',
    '          $lastEmittedTs = $tsKey',
    '          $lastFreshAtMs = $now',
    '          $freshInSec += 1',
    '        }',
    '        $staleMs = if ($lastFreshAtMs -gt 0.0) { $now - $lastFreshAtMs } else { 0.0 }',
    '        $magSum = [Math]::Abs($gx) + [Math]::Abs($gy) + [Math]::Abs($gz)',
    '        if ($isFresh -eq 0 -and $magSum -gt 1.5 -and $staleMs -ge 2500.0) {',
    '          [Console]::Out.WriteLine("R|frozen_ts")',
    '          [Console]::Out.Flush()',
    '          Release-XenonSensors $s',
    '          Start-Sleep -Milliseconds 150',
    '          $s = Bind-XenonSensors',
    '          $rebinds += 1',
    '          $lastEmittedTs = ""',
    '          $lastFreshAtMs = $sw.Elapsed.TotalMilliseconds',
    '          $prevLoop = $lastFreshAtMs',
    '          continue',
    '        }',
    '        $outGx = $gx; $outGy = $gy; $outGz = $gz',
    '        if ($isFresh -eq 0 -and $magSum -gt 1.5 -and $staleMs -gt 450.0) {',
    '          $outGx = 0.0; $outGy = 0.0; $outGz = 0.0',
    '        }',
    '        $ax = 0.0; $ay = 0.0; $az = 0.0; $hasA = 0',
    '        $ar = $aSlot[0]',
    '        if ($null -ne $ar) {',
    '          try { $ax = $ar.AccelerationX * $gConst; $ay = $ar.AccelerationY * $gConst; $az = $ar.AccelerationZ * $gConst; $hasA = 1 } catch {}',
    '        }',
    '        $line = [string]::Format($inv, "S|{0:F3}|{1:F3}|{2:F3}|{3:F3}|{4:F3}|{5:F3}|{6}|{7}|{8}", $outGx, $outGy, $outGz, $ax, $ay, $az, $hasA, $tsKey, $isFresh)',
    '        [Console]::Out.WriteLine($line)',
    '        [Console]::Out.Flush()',
    '        $samplesInSec += 1',
    '      } else {',
    '        $nullStreak += 1',
    '        if ($nullStreak -ge 100) {',
    '          [Console]::Out.WriteLine("R|no_event")',
    '          [Console]::Out.Flush()',
    '          Release-XenonSensors $s',
    '          Start-Sleep -Milliseconds 150',
    '          $s = Bind-XenonSensors',
    '          $rebinds += 1',
    '          $nullStreak = 0',
    '          $lastEmittedTs = ""',
    '          $lastFreshAtMs = $sw.Elapsed.TotalMilliseconds',
    '          $prevLoop = $lastFreshAtMs',
    '          continue',
    '        }',
    '      }',
    '    } else {',
    '      $now = $sw.Elapsed.TotalMilliseconds',
    '      if (($now - $prevLoop) -gt 2000.0 -and $prevLoop -gt 0.0) {',
    '        [Console]::Out.WriteLine("R|wake_jump")',
    '        [Console]::Out.Flush()',
    '        Release-XenonSensors $s',
    '        Start-Sleep -Milliseconds 250',
    '        $s = Bind-XenonSensors',
    '        $rebinds += 1',
    '        $nullStreak = 0',
    '        $nextTick = $sw.Elapsed.TotalMilliseconds',
    '        $prevLoop = $nextTick',
    '        continue',
    '      }',
    '      $prevLoop = $now',
    '      $gr = $null',
    '      try { $gr = $s.g.GetCurrentReading() } catch { $lastErr = ($_.Exception.Message -replace "[\\r\\n|]+", " "); $gr = $null; $nullStreak += 10 }',
    '      if ($null -ne $gr) {',
    '        $nullStreak = 0',
    '        $tsKey = ""',
    '        try { $tsKey = [string]$gr.Timestamp.UtcTicks } catch { $tsKey = "" }',
    '        $magSum = [Math]::Abs($gr.AngularVelocityX) + [Math]::Abs($gr.AngularVelocityY) + [Math]::Abs($gr.AngularVelocityZ)',
    '        if ($tsKey -ne "" -and $tsKey -eq $lastReadingTs -and $magSum -gt 1.5) {',
    '          $frozenTicks += 1',
    '        } else {',
    '          $lastReadingTs = $tsKey',
    '          $frozenTicks = 0',
    '        }',
    '        if ($frozenTicks -ge 200) {',
    '          [Console]::Out.WriteLine("R|frozen_ts")',
    '          [Console]::Out.Flush()',
    '          Release-XenonSensors $s',
    '          Start-Sleep -Milliseconds 150',
    '          $s = Bind-XenonSensors',
    '          $rebinds += 1',
    '          $frozenTicks = 0',
    '          $lastReadingTs = ""',
    '          continue',
    '        }',
    '        $ax = 0.0; $ay = 0.0; $az = 0.0; $hasA = 0',
    '        if ($null -ne $s.a) {',
    '          try {',
    '            $ar = $s.a.GetCurrentReading()',
    '            if ($null -ne $ar) { $ax = $ar.AccelerationX * $gConst; $ay = $ar.AccelerationY * $gConst; $az = $ar.AccelerationZ * $gConst; $hasA = 1 }',
    '          } catch {}',
    '        }',
    '        $isFresh = 1',
    '        if ($tsKey -ne "" -and $tsKey -eq $lastEmittedTs) { $isFresh = 0 }',
    '        if ($tsKey -ne "") { $lastEmittedTs = $tsKey }',
    '        if ($isFresh -eq 1) { $freshInSec += 1 }',
    '        $line = [string]::Format($inv, "S|{0:F3}|{1:F3}|{2:F3}|{3:F3}|{4:F3}|{5:F3}|{6}|{7}|{8}", $gr.AngularVelocityX, $gr.AngularVelocityY, $gr.AngularVelocityZ, $ax, $ay, $az, $hasA, $tsKey, $isFresh)',
    '        [Console]::Out.WriteLine($line)',
    '        [Console]::Out.Flush()',
    '        $samplesInSec += 1',
    '      } else {',
    '        $nullStreak += 1',
    '        if ($nullStreak -ge 30) {',
    '          [Console]::Out.WriteLine("R|null_streak")',
    '          [Console]::Out.Flush()',
    '          Release-XenonSensors $s',
    '          Start-Sleep -Milliseconds 150',
    '          $s = Bind-XenonSensors',
    '          $rebinds += 1',
    '          $nullStreak = 0',
    '        }',
    '      }',
    '      $nextTick += 10.0',
    '      $rem = [int]($nextTick - $sw.Elapsed.TotalMilliseconds)',
    '      if ($rem -lt -50) { $nextTick = $sw.Elapsed.TotalMilliseconds; $rem = 0 }',
    '      if ($rem -gt 0) { [System.Threading.Thread]::Sleep($rem) }',
    '    }',
    '    if (($sw.Elapsed.TotalMilliseconds - $diagTick) -ge 1000.0) {',
    '      $diagLine = [string]::Format($inv, "D|{0}|{1}|{2}|{3}|{4}", $samplesInSec, $rebinds, $nullStreak, $freshInSec, $lastErr)',
    '      [Console]::Out.WriteLine($diagLine)',
    '      [Console]::Out.Flush()',
    '      $samplesInSec = 0',
    '      $freshInSec = 0',
    '      $diagTick = $sw.Elapsed.TotalMilliseconds',
    '      $lastErr = ""',
    '    }',
    '  }',
    '} finally {',
    '  Release-XenonSensors $s',
    '  try { $wake.Dispose() } catch {}',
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
        const parsedAct = parts[4] !== undefined ? Number(parts[4]) : NaN
        const actualGyroMs = Number.isFinite(parsedAct) ? parsedAct : undefined
        const hasAccelDevice = parts[5] !== undefined ? parts[5] === '1' : undefined
        const parsedAMin = parts[6] !== undefined ? Number(parts[6]) : NaN
        const minAccelMs = Number.isFinite(parsedAMin) ? parsedAMin : undefined
        const parsedAAct = parts[7] !== undefined ? Number(parts[7]) : NaN
        const actualAccelMs = Number.isFinite(parsedAAct) ? parsedAAct : undefined
        const deliveryMode = (parts[8] ?? '').trim() || undefined
        return {
            type: 'ready',
            model,
            ...(apartment ? { apartment } : {}),
            ...(minGyroMs !== undefined ? { minGyroMs } : {}),
            ...(actualGyroMs !== undefined ? { actualGyroMs } : {}),
            ...(hasAccelDevice !== undefined ? { hasAccelDevice } : {}),
            ...(minAccelMs !== undefined ? { minAccelMs } : {}),
            ...(actualAccelMs !== undefined ? { actualAccelMs } : {}),
            ...(deliveryMode ? { deliveryMode } : {}),
        }
    }
    if (line.startsWith('R|')) {
        return { type: 'rebind', reason: line.slice(2).trim() || 'unknown' }
    }
    if (line.startsWith('D|')) {
        const parts = line.split('|')
        const hz = Number(parts[1])
        const rebinds = Number(parts[2])
        const nullCount = Number(parts[3])
        if (!Number.isFinite(hz) || !Number.isFinite(rebinds) || !Number.isFinite(nullCount)) {
            return null
        }
        const maybeFresh = parts.length >= 6 ? Number(parts[4]) : NaN
        const hasFresh = Number.isFinite(maybeFresh)
        const lastErr = (parts.slice(hasFresh ? 5 : 4).join('|') ?? '').trim() || undefined
        return {
            type: 'diag',
            hz,
            ...(hasFresh ? { freshHz: maybeFresh } : {}),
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
    const sensorTs = parts.length >= 9 ? (parts[8] ?? '').trim() || undefined : undefined
    const isNew = parts.length >= 10 ? parts[9] === '1' : undefined
    return {
        type: 'sample',
        gx,
        gy,
        gz,
        ax,
        ay,
        az,
        hasAccel: parts[7] === '1',
        ...(sensorTs ? { sensorTs } : {}),
        ...(isNew !== undefined ? { isNew } : {}),
        ts: nowMs,
    }
}

export interface SpawnLike {
    stdout: EventEmitter | null
    stderr?: EventEmitter | null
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
    private stderrBuffer = ''
    private subscribers = new Map<NativeGyroSubscriber, { count: number; onDestroyed: () => void }>()
    private model = ''
    private unavailableUntilMs = 0
    private active = false
    private lastSampleAtMs = 0
    private restartTimer: ReturnType<typeof setTimeout> | null = null
    private watchdogTimer: ReturnType<typeof setInterval> | null = null
    private noSensorReported = false
    private hasEverBeenReady = false
    private transientNoSensorRetries = 0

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
            this.hasEverBeenReady = false
            this.transientNoSensorRetries = 0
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
            this.hasEverBeenReady = false
            this.transientNoSensorRetries = 0
            this.stopProcess()
        }
    }

    dispose(): void {
        for (const [sub, entry] of this.subscribers.entries()) {
            sub.removeListener('destroyed', entry.onDestroyed)
        }
        this.subscribers.clear()
        this.hasEverBeenReady = false
        this.transientNoSensorRetries = 0
        this.stopProcess()
    }

    getStatus(): WinSensorBridgeStatus {
        return {
            supported: this.platform === 'win32' && this.nowFn() >= this.unavailableUntilMs,
            active: this.active,
            model: this.model,
        }
    }

    notifyPowerEvent(state: 'suspend' | 'resume'): void {
        this.broadcast({ type: 'power', state })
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
                this.broadcast({ type: 'worker_restart' })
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
                { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
            )
            this.child = child
            this.stdoutBuffer = ''
            this.stderrBuffer = ''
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
                            this.hasEverBeenReady = true
                            this.transientNoSensorRetries = 0
                            this.model = parsed.model
                            this.lastSampleAtMs = this.nowFn()
                        } else if (parsed.type === 'sample') {
                            this.active = true
                            this.hasEverBeenReady = true
                            this.transientNoSensorRetries = 0
                            this.lastSampleAtMs = this.nowFn()
                        } else if (parsed.type === 'diag') {
                            if (parsed.hz > 0) {
                                this.lastSampleAtMs = this.nowFn()
                            }
                        } else if (parsed.type === 'unavailable') {
                            this.active = false
                            if (this.hasEverBeenReady && this.transientNoSensorRetries < MAX_TRANSIENT_NO_SENSOR_RETRIES) {
                                this.transientNoSensorRetries += 1
                                this.broadcast({ type: 'unavailable', reason: 'transient_no_sensor' })
                                newlineIdx = this.stdoutBuffer.indexOf('\n')
                                continue
                            } else {
                                this.noSensorReported = true
                                this.unavailableUntilMs = this.nowFn() + UNAVAILABLE_CACHE_MS
                            }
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
            const onExit = (code?: number | null) => {
                if (this.child === child) {
                    this.cleanupChildListeners()
                    this.clearTimers()
                    this.child = null
                    this.active = false
                    this.broadcast({ type: 'worker_exit', code: typeof code === 'number' ? code : null })
                    // Unexpected exit while subscribers are still listening: auto-restart with backoff.
                    if (!this.noSensorReported && this.subscribers.size > 0) {
                        this.scheduleRestart()
                    }
                }
            }

            const onStderr = (chunk: Buffer | string) => {
                this.stderrBuffer += chunk.toString()
                if (this.stderrBuffer.length > 4096) {
                    this.stderrBuffer = this.stderrBuffer.slice(-4096)
                }
                let idx = this.stderrBuffer.indexOf('\n')
                while (idx !== -1) {
                    const errLine = this.stderrBuffer.slice(0, idx).replace(/[\r\n|]+/g, ' ').trim()
                    this.stderrBuffer = this.stderrBuffer.slice(idx + 1)
                    if (errLine) {
                        this.broadcast({ type: 'error', reason: errLine.slice(0, 200) })
                    }
                    idx = this.stderrBuffer.indexOf('\n')
                }
            }

            child.stdout?.on('data', onData)
            child.stderr?.on('data', onStderr)
            child.on('error', onError)
            child.on('exit', onExit)
            this.childCleanup = () => {
                child.stdout?.removeListener('data', onData)
                child.stderr?.removeListener('data', onStderr)
                child.removeListener?.('error', onError)
                child.removeListener?.('exit', onExit)
            }

            // Watchdog: if the PowerShell WinRT worker goes silent for >5 s while subscribed, restart it.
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
