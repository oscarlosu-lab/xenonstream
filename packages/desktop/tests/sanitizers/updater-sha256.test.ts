import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import {
    computeFileSha256,
    createUpdateSnoozeUntil,
    DEFAULT_AUTO_CHECK_COOLDOWN_MS,
    findSha256SumsAsset,
    getLocalInstallerFileName,
    isPrereleaseVersion,
    isTrustedReleaseDownloadUrl,
    parseSha256Sums,
    retryWhileLocked,
    selectLatestRelease,
    selectReleaseAsset,
    shouldPromptForUpdate,
    shouldRunAutomaticUpdateCheck,
    verifyDownloadedAsset,
    writeStreamToFile,
} from '../../main/helpers/updaterCore'

describe('Updater SHA-256 verification and asset selection', () => {
    let tmpDir: string

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xenonstream-updater-test-'))
    })

    afterEach(() => {
        fs.rmSync(tmpDir, { recursive: true, force: true })
    })

    it('parses SHA256SUMS.txt lines cleanly', () => {
        const hashA = 'a'.repeat(64)
        const hashB = 'B'.repeat(64)
        const sums = parseSha256Sums(`
# release checksums
${hashA}  XenonStream-Setup-1.1.0.exe
${hashB} *./XenonStream-1.1.0.AppImage
invalid-line
`)
        expect(sums.get('XenonStream-Setup-1.1.0.exe')).toBe(hashA)
        expect(sums.get('XenonStream-1.1.0.AppImage')).toBe(hashB.toLowerCase())
        expect(sums.size).toBe(2)
    })

    it('selects platform-appropriate trusted GitHub release assets and rejects untrusted hosts', () => {
        const assets = [
            {
                name: 'XenonStream-Setup-1.1.0.exe.blockmap',
                browser_download_url: 'https://github.com/oscarlosu-lab/xenonstream/releases/download/v1.1.0/XenonStream-Setup-1.1.0.exe.blockmap',
            },
            {
                name: 'XenonStream-Setup-1.1.0.exe',
                browser_download_url: 'https://github.com/oscarlosu-lab/xenonstream/releases/download/v1.1.0/XenonStream-Setup-1.1.0.exe',
            },
            {
                name: 'XenonStream-1.1.0.AppImage',
                browser_download_url: 'https://objects.githubusercontent.com/github-production-release-asset/XenonStream-1.1.0.AppImage',
            },
            {
                name: 'XenonStream-1.1.0-universal.dmg',
                browser_download_url: 'https://github.com/oscarlosu-lab/xenonstream/releases/download/v1.1.0/XenonStream-1.1.0-universal.dmg',
            },
            {
                name: 'SHA256SUMS.txt',
                browser_download_url: 'https://github.com/oscarlosu-lab/xenonstream/releases/download/v1.1.0/SHA256SUMS.txt',
            },
        ]

        expect(selectReleaseAsset(assets, 'win32')?.name).toBe('XenonStream-Setup-1.1.0.exe')
        expect(selectReleaseAsset(assets, 'linux')?.name).toBe('XenonStream-1.1.0.AppImage')
        expect(selectReleaseAsset(assets, 'darwin')?.name).toBe('XenonStream-1.1.0-universal.dmg')
        expect(findSha256SumsAsset(assets)?.name).toBe('SHA256SUMS.txt')

        expect(isTrustedReleaseDownloadUrl('http://github.com/evil.exe')).toBe(false)
        expect(isTrustedReleaseDownloadUrl('https://evil.example.com/XenonStream-Setup-1.1.0.exe')).toBe(false)
        expect(selectReleaseAsset([
            { name: 'XenonStream-Setup-1.1.0.exe', browser_download_url: 'https://evil.example.com/setup.exe' },
        ], 'win32')).toBeNull()
    })

    it('verifies matching SHA-256 and rejects tampered installers', async () => {
        const filePath = path.join(tmpDir, 'XenonStream-Setup-1.1.0.exe')
        const payload = Buffer.from('xenonstream-valid-installer-binary')
        fs.writeFileSync(filePath, payload)

        const expectedHash = crypto.createHash('sha256').update(payload).digest('hex')
        expect(await computeFileSha256(filePath)).toBe(expectedHash)

        const sumsText = `${expectedHash}  XenonStream-Setup-1.1.0.exe\n`
        const valid = await verifyDownloadedAsset(filePath, 'XenonStream-Setup-1.1.0.exe', sumsText)
        expect(valid.ok).toBe(true)
        expect(valid.expected).toBe(expectedHash)

        fs.writeFileSync(filePath, Buffer.from('tampered-binary'))
        const tampered = await verifyDownloadedAsset(filePath, 'XenonStream-Setup-1.1.0.exe', sumsText)
        expect(tampered.ok).toBe(false)
        expect(tampered.actual).not.toBe(expectedHash)
    })

    it('returns constant taint-free local installer filenames even for adversarial asset names', () => {
        expect(getLocalInstallerFileName('../../evil; calc.exe', 'win32')).toBe('XenonStream-Setup.exe')
        expect(getLocalInstallerFileName('../../evil`whoami`.dmg', 'darwin')).toBe('XenonStream-Update.dmg')
        expect(getLocalInstallerFileName('$(whoami).AppImage', 'linux')).toBe('XenonStream-Update.AppImage')
        expect(getLocalInstallerFileName('../../evil; rm -rf /.deb', 'linux')).toBe('XenonStream-Update.deb')
    })

    it('resolves writeStreamToFile only after the file handle is closed', async () => {
        const dest = path.join(tmpDir, 'XenonStream-Setup.exe')
        const payload = crypto.randomBytes(256 * 1024)
        await writeStreamToFile(Readable.from([payload.subarray(0, 1000), payload.subarray(1000)]), dest)
        // Exclusive rename succeeds on Windows only when no handle is still open.
        const renamed = `${dest}.moved`
        fs.renameSync(dest, renamed)
        expect(fs.readFileSync(renamed).equals(payload)).toBe(true)
    })

    it('enforces snooze, skip, cooldown, and manual override policy', () => {
        const now = Date.UTC(2026, 11, 31, 12, 0, 0)
        const snooze = createUpdateSnoozeUntil(now)
        expect(shouldPromptForUpdate('v2.0.0', true, '', snooze, now + 23 * 3600_000, false)).toBe(false)
        expect(shouldPromptForUpdate('v2.0.0', true, '', snooze, now + 24 * 3600_000, false)).toBe(true)
        expect(shouldPromptForUpdate('v2.0.0', true, '2.0.0', 0, now, false)).toBe(false)
        expect(shouldPromptForUpdate('v2.1.0', true, '2.0.0', 0, now, false)).toBe(true)
        expect(shouldPromptForUpdate('v2.0.0', false, '2.0.0', snooze, now, true)).toBe(true)
        expect(shouldRunAutomaticUpdateCheck(false, 0, now)).toBe(false)
        expect(shouldRunAutomaticUpdateCheck(true, 0, now)).toBe(true)
        expect(shouldRunAutomaticUpdateCheck(true, now - DEFAULT_AUTO_CHECK_COOLDOWN_MS + 1000, now)).toBe(false)
        expect(shouldRunAutomaticUpdateCheck(true, now - DEFAULT_AUTO_CHECK_COOLDOWN_MS, now)).toBe(true)
        expect(shouldRunAutomaticUpdateCheck(true, now + 3600_000, now)).toBe(true)
    })

    it('rejects writeStreamToFile when the source stream errors', async () => {
        const dest = path.join(tmpDir, 'broken.exe')
        const source = new Readable({ read() { this.destroy(new Error('network reset')) } })
        await expect(writeStreamToFile(source, dest)).rejects.toThrow('network reset')
    })

    it('retries only transient file-lock errors when launching the installer', async () => {
        const sleep = jest.fn(() => Promise.resolve())
        let calls = 0
        const result = await retryWhileLocked(async () => {
            calls++
            if (calls < 3) throw Object.assign(new Error('spawn installer EACCES'), { code: 'EACCES' })
            return 'launched'
        }, 5, 10, sleep)
        expect(result).toBe('launched')
        expect(calls).toBe(3)
        expect(sleep).toHaveBeenCalledTimes(2)

        let otherCalls = 0
        await expect(retryWhileLocked(async () => {
            otherCalls++
            throw new Error('Failed to launch installer: file not found')
        }, 5, 10, sleep)).rejects.toThrow('file not found')
        expect(otherCalls).toBe(1)

        await expect(retryWhileLocked(async () => {
            throw new Error('The process cannot access the file because it is being used by another process')
        }, 2, 10, sleep)).rejects.toThrow('another process')
    })

    it('detects -rc/-beta/-alpha prerelease versions and selects latest non-draft release cleanly', () => {
        expect(isPrereleaseVersion('1.4.0-rc.1')).toBe(true)
        expect(isPrereleaseVersion('1.4.0-beta.2')).toBe(true)
        expect(isPrereleaseVersion('1.4.0-alpha.1')).toBe(true)
        expect(isPrereleaseVersion('1.4.0')).toBe(false)

        const releases = [
            { tag_name: 'v1.4.1-draft', body: '', html_url: '', prerelease: false, draft: true },
            { tag_name: '1.4.0-rc.2', body: '', html_url: '', prerelease: true, draft: false },
            { tag_name: 'v1.3.0', body: '', html_url: '', prerelease: false, draft: false },
        ]
        // Stable channel skips drafts and prereleases
        expect(selectLatestRelease(releases, false)?.tag_name).toBe('v1.3.0')
        // Prerelease channel skips drafts, accepts newer RC AND accepts newer stable release
        expect(selectLatestRelease(releases, true)?.tag_name).toBe('1.4.0-rc.2')
        expect(selectLatestRelease([
            { tag_name: 'v1.4.0', body: '', html_url: '', prerelease: false, draft: false },
            { tag_name: '1.4.0-rc.1', body: '', html_url: '', prerelease: true, draft: false },
        ], true)?.tag_name).toBe('v1.4.0')
    })
})
