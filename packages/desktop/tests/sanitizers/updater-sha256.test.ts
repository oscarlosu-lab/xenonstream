import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
    computeFileSha256,
    findSha256SumsAsset,
    getLocalInstallerFileName,
    isTrustedReleaseDownloadUrl,
    parseSha256Sums,
    selectReleaseAsset,
    verifyDownloadedAsset,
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
})
