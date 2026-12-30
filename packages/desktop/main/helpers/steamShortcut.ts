import fs from 'node:fs'
import https from 'node:https'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { app } from 'electron'
import { LaunchEnvironment, launchTarget, validateProfileName } from './instanceProfile'

const VDF_TYPE_MAP = 0x00
const VDF_TYPE_STRING = 0x01
const VDF_TYPE_INT = 0x02
const VDF_TYPE_END = 0x08

const MAX_ARTWORK_BYTES = 10 * 1024 * 1024
const ARTWORK_TIMEOUT_MS = 8_000
const MAX_REDIRECTS = 3

const TRUSTED_ARTWORK_HOSTS = new Set([
    'store-images.s-microsoft.com',
    'store-images.microsoft.com',
    'images-eds-ssl.xboxlive.com',
    'compass.xboxlive.com',
    'images.xboxlive.com',
])

export type VdfValue = string | number | VdfObject
export interface VdfObject {
    [key: string]: VdfValue
}

export interface SteamShortcutArtworkUrls {
    poster?: string
    hero?: string
    header?: string
    logo?: string
}

export interface SteamShortcutResult {
    ok: boolean
    profilesUpdated: number
    artworkCount: number
    appId?: number
    reason?: string
}

export interface SteamShortcutDeps {
    homeDir?: string
    extraSteamRoots?: string[]
    fallbackIconPath?: string
    fetchImage?: (url: string) => Promise<Buffer | null>
    readWindowsSteamPath?: () => string | null
}

const CRC32_TABLE = (() => {
    const table = new Uint32Array(256)
    for (let i = 0; i < 256; i++) {
        let c = i
        for (let k = 0; k < 8; k++) {
            c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
        }
        table[i] = c >>> 0
    }
    return table
})()

export function crc32Utf8(input: string): number {
    const bytes = Buffer.from(input, 'utf8')
    let crc = 0xffffffff
    for (let i = 0; i < bytes.length; i++) {
        crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
    }
    return (crc ^ 0xffffffff) >>> 0
}

/**
 * Standard Steam non-Steam shortcut 32-bit unsigned appid used in shortcuts.vdf and config/grid/<appid>*.png.
 */
export function computeSteamShortcutAppId(exe: string, appName: string): number {
    return ((crc32Utf8(exe + appName) | 0x80000000) >>> 0)
}

function readCString(buf: Buffer, offset: number): { value: string; nextOffset: number } {
    const nul = buf.indexOf(0x00, offset)
    if (nul === -1) {
        throw new Error('Unterminated VDF string')
    }
    return {
        value: buf.subarray(offset, nul).toString('utf8'),
        nextOffset: nul + 1,
    }
}

function parseVdfMap(buf: Buffer, startOffset: number): { map: VdfObject; nextOffset: number } {
    const map: VdfObject = {}
    let offset = startOffset
    while (offset < buf.length) {
        const type = buf[offset]
        offset += 1
        if (type === VDF_TYPE_END) {
            return { map, nextOffset: offset }
        }
        const keyRes = readCString(buf, offset)
        offset = keyRes.nextOffset
        if (type === VDF_TYPE_MAP) {
            const sub = parseVdfMap(buf, offset)
            map[keyRes.value] = sub.map
            offset = sub.nextOffset
        } else if (type === VDF_TYPE_STRING) {
            const valRes = readCString(buf, offset)
            map[keyRes.value] = valRes.value
            offset = valRes.nextOffset
        } else if (type === VDF_TYPE_INT) {
            if (offset + 4 > buf.length) {
                throw new Error('Truncated VDF int32')
            }
            map[keyRes.value] = buf.readUInt32LE(offset)
            offset += 4
        } else {
            throw new Error(`Unsupported binary VDF field type: ${type}`)
        }
    }
    throw new Error('Truncated VDF map: missing end marker')
}

/** Parses a Steam binary shortcuts.vdf buffer into an ordered list of shortcut entries. */
export function parseShortcutsVdf(buf: Buffer): VdfObject[] {
    if (!buf || buf.length === 0) {
        return []
    }
    const { map } = parseVdfMap(buf, 0)
    const rootKey = Object.keys(map).find((k) => k.toLowerCase() === 'shortcuts')
    const shortcutsNode = rootKey ? map[rootKey] : undefined
    if (!shortcutsNode || typeof shortcutsNode !== 'object') {
        return []
    }
    return Object.keys(shortcutsNode)
        .sort((a, b) => Number(a) - Number(b))
        .map((k) => shortcutsNode[k])
        .filter((v): v is VdfObject => Boolean(v && typeof v === 'object'))
}

function serializeVdfMap(map: VdfObject, chunks: Buffer[]): void {
    for (const [key, value] of Object.entries(map)) {
        const keyBuf = Buffer.from(key, 'utf8')
        if (value && typeof value === 'object') {
            chunks.push(Buffer.from([VDF_TYPE_MAP]), keyBuf, Buffer.from([0x00]))
            serializeVdfMap(value, chunks)
            chunks.push(Buffer.from([VDF_TYPE_END]))
        } else if (typeof value === 'number' && Number.isFinite(value)) {
            const intBuf = Buffer.alloc(4)
            intBuf.writeUInt32LE(value >>> 0, 0)
            chunks.push(Buffer.from([VDF_TYPE_INT]), keyBuf, Buffer.from([0x00]), intBuf)
        } else {
            const valBuf = Buffer.from(String(value ?? ''), 'utf8')
            chunks.push(Buffer.from([VDF_TYPE_STRING]), keyBuf, Buffer.from([0x00]), valBuf, Buffer.from([0x00]))
        }
    }
}

/** Serializes shortcut entries into Steam's binary shortcuts.vdf format. */
export function serializeShortcutsVdf(entries: readonly VdfObject[]): Buffer {
    const shortcuts: VdfObject = {}
    for (let i = 0; i < entries.length; i++) {
        shortcuts[String(i)] = entries[i]
    }
    const chunks: Buffer[] = []
    serializeVdfMap({ shortcuts }, chunks)
    chunks.push(Buffer.from([VDF_TYPE_END]))
    return Buffer.concat(chunks)
}

function getFieldCI(entry: VdfObject, name: string): VdfValue | undefined {
    const lower = name.toLowerCase()
    for (const key of Object.keys(entry)) {
        if (key.toLowerCase() === lower) {
            return entry[key]
        }
    }
    return undefined
}

function cleanShortcutText(value: unknown, maxLength = 80): string {
    return String(value ?? '')
        .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maxLength)
}

export function isTrustedSteamArtworkUrl(rawUrl: unknown): string | null {
    if (typeof rawUrl !== 'string') {
        return null
    }
    const trimmed = rawUrl.trim()
    if (!trimmed) {
        return null
    }
    const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed
    try {
        const parsed = new URL(normalized)
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
            return null
        }
        const host = parsed.hostname.toLowerCase()
        if (!TRUSTED_ARTWORK_HOSTS.has(host)) {
            return null
        }
        return parsed.toString()
    } catch {
        return null
    }
}

export function detectImageExtension(buf: Buffer | null | undefined): '.png' | '.jpg' | null {
    if (!buf || buf.length < 3) {
        return null
    }
    if (
        buf.length >= 8
        && buf[0] === 0x89
        && buf[1] === 0x50
        && buf[2] === 0x4e
        && buf[3] === 0x47
        && buf[4] === 0x0d
        && buf[5] === 0x0a
        && buf[6] === 0x1a
        && buf[7] === 0x0a
    ) {
        return '.png'
    }
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
        return '.jpg'
    }
    return null
}

export function parseWindowsSteamPathRegistryOutput(stdout: string): string | null {
    if (!stdout) {
        return null
    }
    const match = stdout.match(/SteamPath\s+REG_\w+\s+(.+)/i)
    if (!match?.[1]) {
        return null
    }
    const cleaned = match[1].trim().replace(/\//g, '\\')
    return cleaned !== '' ? cleaned : null
}

function readWindowsSteamPathFromRegistry(): string | null {
    try {
        const stdout = execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], {
            encoding: 'utf8',
            timeout: 1500,
            windowsHide: true,
        })
        return parseWindowsSteamPathRegistryOutput(stdout)
    } catch {
        return null
    }
}

function downloadTrustedImage(rawUrl: string, redirectsLeft = MAX_REDIRECTS): Promise<Buffer | null> {
    const safeUrl = isTrustedSteamArtworkUrl(rawUrl)
    if (!safeUrl) {
        return Promise.resolve(null)
    }
    return new Promise((resolve) => {
        const req = https.get(safeUrl, { timeout: ARTWORK_TIMEOUT_MS }, (res) => {
            const status = res.statusCode ?? 0
            if (status >= 300 && status < 400 && res.headers.location && redirectsLeft > 0) {
                res.resume()
                let nextUrl = res.headers.location
                try {
                    nextUrl = new URL(res.headers.location, safeUrl).toString()
                } catch {
                    resolve(null)
                    return
                }
                void downloadTrustedImage(nextUrl, redirectsLeft - 1).then(resolve)
                return
            }
            const contentType = String(res.headers['content-type'] ?? '').toLowerCase()
            if (status !== 200 || !contentType.startsWith('image/')) {
                res.resume()
                resolve(null)
                return
            }
            const chunks: Buffer[] = []
            let total = 0
            res.on('data', (chunk: Buffer) => {
                total += chunk.length
                if (total > MAX_ARTWORK_BYTES) {
                    res.destroy()
                    resolve(null)
                    return
                }
                chunks.push(chunk)
            })
            res.on('end', () => {
                if (chunks.length === 0) {
                    resolve(null)
                    return
                }
                const data = Buffer.concat(chunks)
                resolve(detectImageExtension(data) ? data : null)
            })
            res.on('error', () => resolve(null))
        })
        req.on('timeout', () => {
            req.destroy()
            resolve(null)
        })
        req.on('error', () => resolve(null))
    })
}

export function findSteamUserDataDirs(
    platform: string,
    env: Record<string, string | undefined>,
    homeDir = os.homedir(),
    extraSteamRoots: readonly string[] = [],
    readWindowsSteamPath?: () => string | null,
): string[] {
    if (platform !== 'win32' && platform !== 'linux') {
        return []
    }
    const candidates: string[] = [...extraSteamRoots]
    if (platform === 'win32') {
        const regPath = (readWindowsSteamPath ?? readWindowsSteamPathFromRegistry)()
        if (regPath) {
            candidates.push(path.join(regPath, 'userdata'))
        }
        const pf86 = env['PROGRAMFILES(X86)'] || env.ProgramFiles || 'C:\\Program Files (x86)'
        const pf = env.PROGRAMFILES || 'C:\\Program Files'
        candidates.push(
            path.join(pf86, 'Steam', 'userdata'),
            path.join(pf, 'Steam', 'userdata'),
            'C:\\Steam\\userdata',
        )
    } else {
        candidates.push(
            path.join(homeDir, '.local', 'share', 'Steam', 'userdata'),
            path.join(homeDir, '.steam', 'steam', 'userdata'),
            path.join(homeDir, '.steam', 'root', 'userdata'),
            path.join(homeDir, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam', 'userdata'),
        )
    }

    const found: string[] = []
    const seen = new Set<string>()
    for (const userdataDir of candidates) {
        if (!userdataDir) continue
        let resolvedRoot: string
        try {
            if (!fs.existsSync(userdataDir)) continue
            resolvedRoot = fs.realpathSync(userdataDir)
        } catch {
            continue
        }
        let dirents: fs.Dirent[]
        try {
            dirents = fs.readdirSync(resolvedRoot, { withFileTypes: true })
        } catch {
            continue
        }
        for (const dirent of dirents) {
            if (!dirent.isDirectory()) continue
            if (!/^\d+$/.test(dirent.name) || dirent.name === '0') continue
            const full = path.join(resolvedRoot, dirent.name)
            const key = platform === 'win32' ? full.toLowerCase() : full
            if (!seen.has(key)) {
                seen.add(key)
                found.push(full)
            }
        }
    }
    return found
}

export function canAddToSteam(
    platform: string,
    env: Record<string, string | undefined>,
    deps: Pick<SteamShortcutDeps, 'homeDir' | 'extraSteamRoots' | 'readWindowsSteamPath'> = {},
): boolean {
    return findSteamUserDataDirs(platform, env, deps.homeDir, deps.extraSteamRoots, deps.readWindowsSteamPath).length > 0
}

function buildSteamCommandSpec(
    titleId: unknown,
    environment: LaunchEnvironment,
): { exe: string; startDir: string; launchOptions: string } | null {
    const { platform, execPath, env, profile } = environment
    const safeProfile = validateProfileName(profile)
    const isGame = typeof titleId === 'string' && titleId.trim() !== ''

    if (isGame) {
        const target = launchTarget(titleId, environment)
        if (!target) {
            return null
        }
        if (platform === 'linux' && env.FLATPAK_ID) {
            return {
                exe: '"/usr/bin/flatpak"',
                startDir: '"/usr/bin"',
                launchOptions: `run ${env.FLATPAK_ID} ${target.args.join(' ')}`.trim(),
            }
        }
        return {
            exe: `"${target.file}"`,
            startDir: `"${path.dirname(target.file)}"`,
            launchOptions: target.args.join(' '),
        }
    }

    if (platform === 'linux' && env.FLATPAK_ID) {
        const extra = safeProfile ? ` --profile=${safeProfile}` : ''
        return {
            exe: '"/usr/bin/flatpak"',
            startDir: '"/usr/bin"',
            launchOptions: `run ${env.FLATPAK_ID}${extra}`,
        }
    }

    const original = platform === 'win32'
        ? env.PORTABLE_EXECUTABLE_FILE
        : (platform === 'linux' ? env.APPIMAGE : undefined)
    const file = original || execPath
    if (!file) {
        return null
    }
    return {
        exe: `"${file}"`,
        startDir: `"${path.dirname(file)}"`,
        launchOptions: safeProfile ? `--profile=${safeProfile}` : '',
    }
}

function resolveDefaultIconBuffer(fallbackIconPath?: string): { iconPath: string; buffer: Buffer | null } {
    const candidates: string[] = []
    if (fallbackIconPath) {
        candidates.push(fallbackIconPath)
    }
    try {
        const appPath = app.getAppPath()
        candidates.push(
            path.join(appPath, 'app', 'images', 'logo.png'),
            path.join(appPath, 'resources', 'icon.png'),
            path.join(appPath, 'renderer', 'public', 'images', 'logo.png'),
        )
    } catch {
        // Running outside Electron (e.g., unit tests)
    }
    for (const candidate of candidates) {
        try {
            if (candidate && fs.existsSync(candidate)) {
                return { iconPath: candidate, buffer: fs.readFileSync(candidate) }
            }
        } catch {
            // Try next candidate
        }
    }
    return { iconPath: '', buffer: null }
}

const USER_OWNED_FIELDS = new Set([
    'tags',
    'lastplaytime',
    'ishidden',
    'allowdesktopconfig',
    'allowoverlay',
    'openvr',
])

function findKeyCI(entry: VdfObject, name: string): string | undefined {
    const lower = name.toLowerCase()
    return Object.keys(entry).find((key) => key.toLowerCase() === lower)
}

function mergeShortcutEntry(existing: VdfObject, nextEntry: VdfObject): VdfObject {
    const merged: VdfObject = { ...existing }
    for (const [key, value] of Object.entries(nextEntry)) {
        const existingKey = findKeyCI(merged, key)
        if (USER_OWNED_FIELDS.has(key.toLowerCase())) {
            if (existingKey === undefined) {
                merged[key] = value
            }
            continue
        }
        merged[existingKey ?? key] = value
    }
    return merged
}

function upsertShortcutEntry(entries: VdfObject[], nextEntry: VdfObject): VdfObject[] {
    const nextExe = String(nextEntry.Exe ?? '').toLowerCase()
    const nextOpts = String(nextEntry.LaunchOptions ?? '').toLowerCase()
    const nextName = String(nextEntry.AppName ?? '').toLowerCase()
    const out = entries.slice()

    const existingIdx = out.findIndex((entry) => {
        const exe = String(getFieldCI(entry, 'Exe') ?? '').toLowerCase()
        const opts = String(getFieldCI(entry, 'LaunchOptions') ?? '').toLowerCase()
        const name = String(getFieldCI(entry, 'AppName') ?? '').toLowerCase()
        return (exe === nextExe && opts === nextOpts) || (exe === nextExe && name === nextName)
    })

    if (existingIdx >= 0) {
        out[existingIdx] = mergeShortcutEntry(out[existingIdx], nextEntry)
    } else {
        out.push(nextEntry)
    }
    return out
}

function writeFileAtomicWithBackup(filePath: string, content: Buffer): void {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    if (fs.existsSync(filePath)) {
        try {
            fs.copyFileSync(filePath, `${filePath}.bak`)
        } catch {
            // Best-effort backup
        }
    }
    const tmpPath = `${filePath}.tmp`
    fs.writeFileSync(tmpPath, content)
    fs.renameSync(tmpPath, filePath)
}

/**
 * Adds XenonStream (or a direct xCloud game shortcut) to every detected Steam userdata profile,
 * writing shortcuts.vdf safely with backup and populating poster/hero/logo/header grid artwork.
 */
export async function addSteamShortcutWithArtwork(
    options: {
        titleId?: string
        name?: string
        artwork?: SteamShortcutArtworkUrls
    },
    environment: LaunchEnvironment,
    deps: SteamShortcutDeps = {},
): Promise<SteamShortcutResult> {
    const userDirs = findSteamUserDataDirs(
        environment.platform,
        environment.env,
        deps.homeDir,
        deps.extraSteamRoots,
        deps.readWindowsSteamPath,
    )
    if (userDirs.length === 0) {
        return { ok: false, profilesUpdated: 0, artworkCount: 0, reason: 'steam_not_found' }
    }

    const command = buildSteamCommandSpec(options.titleId, environment)
    if (!command) {
        return { ok: false, profilesUpdated: 0, artworkCount: 0, reason: 'invalid_target' }
    }

    const isGame = typeof options.titleId === 'string' && options.titleId.trim() !== ''
    const baseName = cleanShortcutText(options.name)
    const appName = isGame ? `${baseName || options.titleId} (XenonStream)` : (baseName || 'XenonStream')
    const appId = computeSteamShortcutAppId(command.exe, appName)

    const { iconPath, buffer: fallbackBuffer } = resolveDefaultIconBuffer(deps.fallbackIconPath)
    const fetchImage = deps.fetchImage ?? ((url: string) => downloadTrustedImage(url))

    const [posterBuf, heroBuf, headerBuf, logoBuf] = await Promise.all([
        options.artwork?.poster ? fetchImage(options.artwork.poster).catch(() => null) : Promise.resolve(null),
        options.artwork?.hero ? fetchImage(options.artwork.hero).catch(() => null) : Promise.resolve(null),
        options.artwork?.header ? fetchImage(options.artwork.header).catch(() => null) : Promise.resolve(null),
        options.artwork?.logo ? fetchImage(options.artwork.logo).catch(() => null) : Promise.resolve(null),
    ])

    const finalPoster = posterBuf ?? fallbackBuffer
    const finalHero = heroBuf ?? headerBuf ?? posterBuf ?? fallbackBuffer
    const finalHeader = headerBuf ?? heroBuf ?? posterBuf ?? fallbackBuffer
    // Only write a custom logo for games; never stamp the XenonStream logo over game heroes.
    const finalLogo = isGame ? logoBuf : (logoBuf ?? fallbackBuffer)

    const entry: VdfObject = {
        appid: appId,
        AppName: appName,
        Exe: command.exe,
        StartDir: command.startDir,
        icon: iconPath,
        ShortcutPath: '',
        LaunchOptions: command.launchOptions,
        IsHidden: 0,
        AllowDesktopConfig: 1,
        AllowOverlay: 1,
        OpenVR: 0,
        Devkit: 0,
        DevkitGameID: '',
        DevkitOverrideAppID: 0,
        LastPlayTime: 0,
        FlatpakAppID: environment.platform === 'linux' && environment.env.FLATPAK_ID ? environment.env.FLATPAK_ID : '',
        tags: {},
    }

    let profilesUpdated = 0
    let artworkCount = 0

    for (const userDir of userDirs) {
        try {
            const configDir = path.join(userDir, 'config')
            const vdfPath = path.join(configDir, 'shortcuts.vdf')
            let existing: VdfObject[] = []
            if (fs.existsSync(vdfPath)) {
                existing = parseShortcutsVdf(fs.readFileSync(vdfPath))
            }
            const updated = upsertShortcutEntry(existing, entry)
            writeFileAtomicWithBackup(vdfPath, serializeShortcutsVdf(updated))
            profilesUpdated += 1

            const gridDir = path.join(configDir, 'grid')
            fs.mkdirSync(gridDir, { recursive: true })
            const assets: Array<[string, Buffer | null]> = [
                [`${appId}p`, finalPoster],
                [`${appId}_hero`, finalHero],
                [`${appId}_logo`, finalLogo],
                [`${appId}`, finalHeader],
            ]
            for (const [stem, data] of assets) {
                const ext = detectImageExtension(data)
                if (data && ext) {
                    fs.writeFileSync(path.join(gridDir, `${stem}${ext}`), data)
                    artworkCount += 1
                }
            }
        } catch {
            // Continue updating remaining Steam user profiles if one fails
        }
    }

    return {
        ok: profilesUpdated > 0,
        profilesUpdated,
        artworkCount,
        appId,
        ...(profilesUpdated === 0 ? { reason: 'write_failed' } : {}),
    }
}
