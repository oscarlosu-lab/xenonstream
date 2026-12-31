import crypto from 'node:crypto'
import fs from 'node:fs'
import { parseSafeExternalUrl } from './externalUrl'

export interface GithubReleaseAsset {
    name: string;
    browser_download_url: string;
    size?: number;
}

export interface GithubReleaseObject {
    tag_name: string;
    body: string;
    html_url: string;
    prerelease?: boolean;
    draft?: boolean;
    assets?: GithubReleaseAsset[];
}

export const DEFAULT_AUTO_CHECK_COOLDOWN_MS = 12 * 60 * 60 * 1000
export const DEFAULT_POSTPONE_DURATION_MS = 24 * 60 * 60 * 1000

export function normalizeVersion(raw: unknown): string {
    return String(raw ?? '').trim().replace(/^[vV]+/, '')
}

export function shouldRunAutomaticUpdateCheck(
    autoCheckEnabled: boolean,
    lastCheckUtcMs: number,
    nowUtcMs: number,
    cooldownMs: number = DEFAULT_AUTO_CHECK_COOLDOWN_MS,
): boolean {
    if (!autoCheckEnabled) return false
    if (!Number.isFinite(lastCheckUtcMs) || lastCheckUtcMs <= 0) return true
    if (nowUtcMs < lastCheckUtcMs) return true
    return (nowUtcMs - lastCheckUtcMs) >= cooldownMs
}

export function shouldPromptForUpdate(
    latestTag: string,
    autoCheckEnabled: boolean,
    skippedVersion: string,
    snoozeUntilUtcMs: number,
    nowUtcMs: number,
    isManualCheck: boolean,
): boolean {
    if (isManualCheck) return true
    if (!autoCheckEnabled) return false
    if (Number.isFinite(snoozeUntilUtcMs) && snoozeUntilUtcMs > 0 && nowUtcMs < snoozeUntilUtcMs) {
        return false
    }
    const normSkipped = normalizeVersion(skippedVersion).toLowerCase()
    const normLatest = normalizeVersion(latestTag).toLowerCase()
    if (normSkipped.length > 0 && normSkipped === normLatest) {
        return false
    }
    return true
}

export function createUpdateSnoozeUntil(nowUtcMs: number, durationMs: number = DEFAULT_POSTPONE_DURATION_MS): number {
    return nowUtcMs + durationMs
}

export function isPrereleaseVersion(version: string): boolean {
    return /(?:^|[-.])(alpha|beta|rc)\b/i.test(String(version || ''))
}

export function selectLatestRelease(
    releases: GithubReleaseObject[] = [],
    includePrereleases = false,
): GithubReleaseObject | null {
    for (const release of releases) {
        if (!release || release.draft === true) {
            continue
        }
        if (!includePrereleases && release.prerelease === true) {
            continue
        }
        return release
    }
    return null
}

const ALLOWED_DOWNLOAD_HOSTS = new Set([
    'github.com',
    'objects.githubusercontent.com',
    'release-assets.githubusercontent.com',
])

const SHA256_LINE_PATTERN = /^([a-fA-F0-9]{64})\s+[* ]?(.+)$/

export function isTrustedReleaseDownloadUrl(rawUrl: unknown): boolean {
    const safeUrl = parseSafeExternalUrl(rawUrl)
    if (safeUrl === null) {
        return false
    }
    try {
        const parsed = new URL(safeUrl)
        return parsed.protocol === 'https:' && ALLOWED_DOWNLOAD_HOSTS.has(parsed.hostname.toLowerCase())
    } catch {
        return false
    }
}

export function parseSha256Sums(content: string): Map<string, string> {
    const sums = new Map<string, string>()
    for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim()
        if (!line || line.startsWith('#')) {
            continue
        }
        const match = SHA256_LINE_PATTERN.exec(line)
        if (!match) {
            continue
        }
        const hash = match[1].toLowerCase()
        const fileName = match[2].trim().replace(/^\.\//, '')
        if (fileName) {
            sums.set(fileName, hash)
        }
    }
    return sums
}

export function findSha256SumsAsset(assets: GithubReleaseAsset[] = []): GithubReleaseAsset | null {
    for (const asset of assets) {
        if (
            asset?.name?.toLowerCase() === 'sha256sums.txt' &&
            isTrustedReleaseDownloadUrl(asset.browser_download_url)
        ) {
            return asset
        }
    }
    return null
}

export function selectReleaseAsset(
    assets: GithubReleaseAsset[] = [],
    platform: NodeJS.Platform,
): GithubReleaseAsset | null {
    const trusted = assets.filter(
        (asset) => asset?.name && isTrustedReleaseDownloadUrl(asset.browser_download_url),
    )

    if (platform === 'win32') {
        const setupExe = trusted.find((a) => /^xenonstream-setup-.*\.exe$/i.test(a.name))
        if (setupExe) {
            return setupExe
        }
        return trusted.find((a) => /\.exe$/i.test(a.name) && !/\.blockmap$/i.test(a.name)) ?? null
    }

    if (platform === 'darwin') {
        return trusted.find((a) => /\.dmg$/i.test(a.name) && !/\.blockmap$/i.test(a.name)) ?? null
    }

    if (platform === 'linux') {
        const appImage = trusted.find((a) => /\.appimage$/i.test(a.name))
        if (appImage) {
            return appImage
        }
        return trusted.find((a) => /\.deb$/i.test(a.name)) ?? null
    }

    return null
}

export function getLocalInstallerFileName(assetName: string, platform: NodeJS.Platform): string {
    if (platform === 'win32') {
        return 'XenonStream-Setup.exe'
    }
    if (platform === 'darwin') {
        return 'XenonStream-Update.dmg'
    }
    if (/\.appimage$/i.test(assetName)) {
        return 'XenonStream-Update.AppImage'
    }
    return 'XenonStream-Update.deb'
}

/**
 * Writes a readable stream to disk and resolves only once the file descriptor is
 * closed. Resolving on 'finish' leaves the handle open for a moment, and Windows
 * then refuses to execute the installer (spawn EACCES / ShellExecute sharing error).
 */
export function writeStreamToFile(source: NodeJS.ReadableStream, destPath: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
        const writer = fs.createWriteStream(destPath)
        let failed = false
        const fail = (error: unknown) => {
            if (failed) return
            failed = true
            writer.destroy()
            reject(error)
        }
        source.on('error', fail)
        writer.on('error', fail)
        writer.on('close', () => {
            if (!failed) resolve()
        })
        source.pipe(writer)
    })
}

const LOCK_ERROR_PATTERN = /EACCES|EBUSY|EPERM|being used by another process|sharing violation/i

/**
 * Retries an action while the target file is transiently locked (e.g. antivirus
 * scanning a freshly downloaded installer). Non-lock errors fail immediately.
 */
export async function retryWhileLocked<T>(
    action: () => Promise<T>,
    attempts = 5,
    delayMs = 500,
    sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<T> {
    let lastError: unknown
    for (let attempt = 1; attempt <= attempts; attempt++) {
        try {
            return await action()
        } catch (error) {
            lastError = error
            const message = error instanceof Error ? `${(error as NodeJS.ErrnoException).code ?? ''} ${error.message}` : String(error)
            if (!LOCK_ERROR_PATTERN.test(message) || attempt === attempts) throw error
            await sleep(delayMs * attempt)
        }
    }
    throw lastError
}

export function computeFileSha256(filePath: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256')
        const stream = fs.createReadStream(filePath)
        stream.on('data', (chunk) => hash.update(chunk))
        stream.on('end', () => resolve(hash.digest('hex').toLowerCase()))
        stream.on('error', reject)
    })
}

export async function verifyDownloadedAsset(
    filePath: string,
    assetName: string,
    sha256SumsText: string,
): Promise<{ ok: boolean; expected: string | null; actual: string }> {
    const sums = parseSha256Sums(sha256SumsText)
    const expected = sums.get(assetName) ?? null
    const actual = await computeFileSha256(filePath)

    if (!expected || expected.length !== 64 || actual.length !== 64) {
        return { ok: false, expected, actual }
    }

    const expectedBuf = Buffer.from(expected, 'hex')
    const actualBuf = Buffer.from(actual, 'hex')
    const ok = expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf)
    return { ok, expected, actual }
}
