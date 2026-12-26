import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

jest.mock('electron', () => ({
    __esModule: true,
    app: { getAppPath: () => '' },
}))

import {
    addSteamShortcutWithArtwork,
    canAddToSteam,
    computeSteamShortcutAppId,
    crc32Utf8,
    findSteamUserDataDirs,
    isTrustedSteamArtworkUrl,
    parseShortcutsVdf,
    serializeShortcutsVdf,
} from '../../main/helpers/steamShortcut'

describe('Steam shortcuts and grid artwork helper', () => {
    const tempDirs: string[] = []

    const makeTempDir = () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xs-steam-'))
        tempDirs.push(dir)
        return dir
    }

    afterEach(() => {
        while (tempDirs.length > 0) {
            const dir = tempDirs.pop()!
            fs.rmSync(dir, { recursive: true, force: true })
        }
    })

    test('computes standard CRC32 and non-Steam appId with high bit set', () => {
        expect(crc32Utf8('123456789')).toBe(0xcbf43926)
        const id1 = computeSteamShortcutAppId('"/usr/bin/xenonstream"', 'XenonStream')
        const id2 = computeSteamShortcutAppId('"/usr/bin/xenonstream"', 'XenonStream')
        expect(id1).toBe(id2)
        expect((id1 & 0x80000000) >>> 0).toBe(0x80000000)
    })

    test('round-trips binary shortcuts.vdf preserving unrelated entries, ints, and nested maps', () => {
        const original = [
            {
                appid: 0x80001234,
                AppName: 'Other Game',
                Exe: '"/games/other"',
                StartDir: '"/games"',
                AllowOverlay: 1,
                tags: { '0': 'Favorites' },
            },
        ]
        const buf = serializeShortcutsVdf(original)
        expect(parseShortcutsVdf(buf)).toEqual(original)
        expect(parseShortcutsVdf(Buffer.alloc(0))).toEqual([])
    })

    test('validates trusted Xbox/Microsoft artwork URLs strictly', () => {
        expect(isTrustedSteamArtworkUrl('//store-images.s-microsoft.com/image/apps.123.png'))
            .toBe('https://store-images.s-microsoft.com/image/apps.123.png')
        expect(isTrustedSteamArtworkUrl('https://images-eds-ssl.xboxlive.com/image?url=abc'))
            .toBe('https://images-eds-ssl.xboxlive.com/image?url=abc')
        expect(isTrustedSteamArtworkUrl('http://store-images.s-microsoft.com/a.png')).toBeNull()
        expect(isTrustedSteamArtworkUrl('https://evil.example/a.png')).toBeNull()
        expect(isTrustedSteamArtworkUrl('https://user:pass@store-images.s-microsoft.com/a.png')).toBeNull()
        expect(isTrustedSteamArtworkUrl('file:///etc/passwd')).toBeNull()
    })

    test('detects Steam userdata dirs on Linux (incl. Flatpak) and returns none on macOS', () => {
        const home = makeTempDir()
        const steamUser = path.join(home, '.local', 'share', 'Steam', 'userdata', '12345678')
        const flatpakUser = path.join(home, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam', 'userdata', '87654321')
        fs.mkdirSync(steamUser, { recursive: true })
        fs.mkdirSync(flatpakUser, { recursive: true })
        fs.mkdirSync(path.join(home, '.local', 'share', 'Steam', 'userdata', '0'), { recursive: true })

        expect(findSteamUserDataDirs('darwin', {}, home)).toEqual([])
        expect(canAddToSteam('darwin', {}, { homeDir: home })).toBe(false)

        const found = findSteamUserDataDirs('linux', {}, home)
        expect(found).toHaveLength(2)
        expect(canAddToSteam('linux', {}, { homeDir: home })).toBe(true)
    })

    test('writes shortcuts.vdf atomically with backup, deduplicates on rerun, and saves all 4 grid PNGs', async () => {
        const home = makeTempDir()
        const steamRoot = path.join(home, 'Steam', 'userdata')
        const userDir = path.join(steamRoot, '42424242')
        const configDir = path.join(userDir, 'config')
        fs.mkdirSync(configDir, { recursive: true })

        const existingEntry = {
            appid: 0x80009999,
            AppName: 'Existing App',
            Exe: '"/bin/existing"',
            StartDir: '"/bin"',
            LaunchOptions: '',
            tags: {},
        }
        const vdfPath = path.join(configDir, 'shortcuts.vdf')
        fs.writeFileSync(vdfPath, serializeShortcutsVdf([existingEntry]))

        const fallbackIcon = path.join(home, 'logo.png')
        fs.writeFileSync(fallbackIcon, Buffer.from('FALLBACK_PNG'))
        const posterBuf = Buffer.from('POSTER_PNG')
        const heroBuf = Buffer.from('HERO_PNG')
        const fetchImage = jest.fn(async (url: string) => {
            if (url.includes('poster')) return posterBuf
            if (url.includes('hero')) return heroBuf
            return null
        })

        const env = {
            platform: 'linux',
            execPath: '/opt/xenonstream/XenonStream.AppImage',
            env: { APPIMAGE: '/opt/xenonstream/XenonStream.AppImage' },
            profile: '',
        }

        const first = await addSteamShortcutWithArtwork(
            {
                titleId: 'halo_inf',
                name: 'Halo Infinite',
                artwork: {
                    poster: 'https://store-images.s-microsoft.com/poster.png',
                    hero: 'https://store-images.s-microsoft.com/hero.png',
                },
            },
            env,
            { homeDir: home, extraSteamRoots: [steamRoot], fallbackIconPath: fallbackIcon, fetchImage },
        )

        expect(first.ok).toBe(true)
        expect(first.profilesUpdated).toBe(1)
        expect(first.artworkCount).toBe(4)
        expect(fs.existsSync(`${vdfPath}.bak`)).toBe(true)

        const parsed = parseShortcutsVdf(fs.readFileSync(vdfPath))
        expect(parsed).toHaveLength(2)
        expect(parsed[0].AppName).toBe('Existing App')
        expect(parsed[1].AppName).toBe('Halo Infinite (XenonStream)')
        expect(parsed[1].LaunchOptions).toBe('--connect=xcloud_halo_inf')

        const gridDir = path.join(configDir, 'grid')
        expect(fs.readFileSync(path.join(gridDir, `${first.appId}p.png`)).toString()).toBe('POSTER_PNG')
        expect(fs.readFileSync(path.join(gridDir, `${first.appId}_hero.png`)).toString()).toBe('HERO_PNG')
        expect(fs.readFileSync(path.join(gridDir, `${first.appId}.png`)).toString()).toBe('HERO_PNG')
        expect(fs.readFileSync(path.join(gridDir, `${first.appId}_logo.png`)).toString()).toBe('FALLBACK_PNG')

        // Second run updates in place instead of duplicating
        const second = await addSteamShortcutWithArtwork(
            { titleId: 'halo_inf', name: 'Halo Infinite' },
            env,
            { homeDir: home, extraSteamRoots: [steamRoot], fallbackIconPath: fallbackIcon, fetchImage },
        )
        expect(second.ok).toBe(true)
        expect(parseShortcutsVdf(fs.readFileSync(vdfPath))).toHaveLength(2)
    })
})
