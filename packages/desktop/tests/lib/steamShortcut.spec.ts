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
    detectImageExtension,
    findSteamUserDataDirs,
    isTrustedSteamArtworkUrl,
    parseShortcutsVdf,
    parseWindowsSteamPathRegistryOutput,
    serializeShortcutsVdf,
} from '../../main/helpers/steamShortcut'

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const JPG_MAGIC = Buffer.from([0xff, 0xd8, 0xff, 0xe0])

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
        // Truncated VDF missing final 0x08 must throw instead of silently losing shortcuts
        expect(() => parseShortcutsVdf(buf.subarray(0, buf.length - 1))).toThrow(/missing end marker/i)
        // Unsupported VDF field type must throw
        expect(() => parseShortcutsVdf(Buffer.from([0x07, 0x61, 0x00, 0x08]))).toThrow(/Unsupported binary VDF/i)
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
        const fallbackBuf = Buffer.concat([PNG_MAGIC, Buffer.from('FALLBACK')])
        fs.writeFileSync(fallbackIcon, fallbackBuf)
        const posterBuf = Buffer.concat([PNG_MAGIC, Buffer.from('POSTER')])
        const heroBuf = Buffer.concat([JPG_MAGIC, Buffer.from('HERO')])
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
                    hero: 'https://store-images.s-microsoft.com/hero.jpg',
                },
            },
            env,
            { homeDir: home, extraSteamRoots: [steamRoot], fallbackIconPath: fallbackIcon, fetchImage },
        )

        expect(first.ok).toBe(true)
        expect(first.profilesUpdated).toBe(1)
        // Game shortcut skips XenonStream logo when no game logo URL is provided
        expect(first.artworkCount).toBe(3)
        expect(fs.existsSync(`${vdfPath}.bak`)).toBe(true)

        const parsed = parseShortcutsVdf(fs.readFileSync(vdfPath))
        expect(parsed).toHaveLength(2)
        expect(parsed[0].AppName).toBe('Existing App')
        expect(parsed[1].AppName).toBe('Halo Infinite (XenonStream)')
        expect(parsed[1].LaunchOptions).toBe('--connect=xcloud_halo_inf')

        const gridDir = path.join(configDir, 'grid')
        expect(fs.readFileSync(path.join(gridDir, `${first.appId}p.png`)).equals(posterBuf)).toBe(true)
        expect(fs.readFileSync(path.join(gridDir, `${first.appId}_hero.jpg`)).equals(heroBuf)).toBe(true)
        expect(fs.readFileSync(path.join(gridDir, `${first.appId}.jpg`)).equals(heroBuf)).toBe(true)
        expect(fs.existsSync(path.join(gridDir, `${first.appId}_logo.png`))).toBe(false)

        // App shortcut writes all 4 assets (including fallback logo)
        const appShortcut = await addSteamShortcutWithArtwork(
            { name: 'XenonStream' },
            env,
            { homeDir: home, extraSteamRoots: [steamRoot], fallbackIconPath: fallbackIcon, fetchImage },
        )
        expect(appShortcut.ok).toBe(true)
        expect(appShortcut.artworkCount).toBe(4)
        expect(fs.existsSync(path.join(gridDir, `${appShortcut.appId}_logo.png`))).toBe(true)

        // Second run preserves user-owned tags/LastPlayTime/IsHidden and updates lowercase keys without duplicating
        const existingGamePath = path.join(configDir, 'shortcuts.vdf')
        const entriesBefore = parseShortcutsVdf(fs.readFileSync(existingGamePath))
        const gameEntry = entriesBefore.find((e) => e.AppName === 'Halo Infinite (XenonStream)')!
        delete gameEntry.AppName
        gameEntry.appname = 'Halo Infinite (XenonStream)'
        gameEntry.tags = { '0': 'Cloud Favorites' }
        gameEntry.LastPlayTime = 1700000000
        gameEntry.IsHidden = 1
        fs.writeFileSync(existingGamePath, serializeShortcutsVdf(entriesBefore))

        const second = await addSteamShortcutWithArtwork(
            { titleId: 'halo_inf', name: 'Halo Infinite' },
            env,
            { homeDir: home, extraSteamRoots: [steamRoot], fallbackIconPath: fallbackIcon, fetchImage },
        )
        expect(second.ok).toBe(true)
        const entriesAfter = parseShortcutsVdf(fs.readFileSync(vdfPath))
        expect(entriesAfter).toHaveLength(3)
        const updatedGame = entriesAfter.find((e) => e.appname === 'Halo Infinite (XenonStream)')!
        expect(updatedGame).toBeDefined()
        expect(updatedGame.AppName).toBeUndefined()
        expect(updatedGame.tags).toEqual({ '0': 'Cloud Favorites' })
        expect(updatedGame.LastPlayTime).toBe(1700000000)
        expect(updatedGame.IsHidden).toBe(1)
    })

    test('detects image magic bytes, Windows registry Steam path, and Flatpak launch command', async () => {
        expect(detectImageExtension(PNG_MAGIC)).toBe('.png')
        expect(detectImageExtension(JPG_MAGIC)).toBe('.jpg')
        expect(detectImageExtension(Buffer.from('NOT_AN_IMAGE'))).toBeNull()

        expect(parseWindowsSteamPathRegistryOutput(
            'HKEY_CURRENT_USER\\Software\\Valve\\Steam\r\n    SteamPath    REG_SZ    d:/games/steam\r\n',
        )).toBe('d:\\games\\steam')
        expect(parseWindowsSteamPathRegistryOutput('')).toBeNull()

        const home = makeTempDir()
        const customWinSteam = path.join(home, 'D_Steam')
        fs.mkdirSync(path.join(customWinSteam, 'userdata', '999999'), { recursive: true })
        const foundWin = findSteamUserDataDirs('win32', {}, home, [], () => customWinSteam)
        expect(foundWin.some((p) => p.includes('999999'))).toBe(true)

        const vdfUser = path.join(customWinSteam, 'userdata', '999999')
        const res = await addSteamShortcutWithArtwork(
            { titleId: 'halo_inf', name: 'Halo Infinite' },
            {
                platform: 'linux',
                execPath: '/app/main/xenonstream-desktop',
                env: { FLATPAK_ID: 'io.github.oscarlosu_lab.xenonstream' },
                profile: '',
            },
            { homeDir: home, extraSteamRoots: [path.join(customWinSteam, 'userdata')], fetchImage: async () => null },
        )
        expect(res.ok).toBe(true)
        const parsed = parseShortcutsVdf(fs.readFileSync(path.join(vdfUser, 'config', 'shortcuts.vdf')))
        expect(parsed[0].Exe).toBe('"/usr/bin/flatpak"')
        expect(parsed[0].LaunchOptions).toBe('run io.github.oscarlosu_lab.xenonstream --connect=xcloud_halo_inf')
    })
})
