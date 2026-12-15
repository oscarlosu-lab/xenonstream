import fs from 'fs'
import os from 'os'
import path from 'path'

const mockPaths: Record<string, string> = {}
const mockWriteShortcut = jest.fn((..._args: any[]) => true)
jest.mock('electron', () => ({
    app: { getPath: (name: string) => mockPaths[name], getAppPath: () => mockPaths.app },
    shell: { writeShortcutLink: (...args: any[]) => mockWriteShortcut(...args) },
}))

import { canCreateShortcut, createDesktopShortcut, desktopEntry, shortcutName } from '../../main/helpers/desktopShortcut'

describe('desktop shortcut', () => {
    let root: string
    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'shortcut-'))
        for (const name of ['desktop', 'userData', 'app']) {
            mockPaths[name] = path.join(root, name)
            fs.mkdirSync(mockPaths[name])
        }
        mockWriteShortcut.mockClear()
    })
    afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

    test('where it is possible', () => {
        expect(canCreateShortcut('win32', {})).toBe(true)
        expect(canCreateShortcut('linux', {})).toBe(true)
        expect(canCreateShortcut('linux', { FLATPAK_ID: 'x' })).toBe(false)
        expect(canCreateShortcut('darwin', {})).toBe(false)
    })

    test('the name is a safe file name and says which app made it', () => {
        expect(shortcutName('Halo: Infinite / Co-op?', 'HALO')).toBe('Halo Infinite Co-op (XenonStream)')
        expect(shortcutName('../../x\n[y]', 'T')).not.toMatch(/[/\\\n]/)
        expect(shortcutName('', 'HALO')).toBe('HALO (XenonStream)')
        expect(shortcutName(undefined, 'HALO')).toBe('HALO (XenonStream)')
        expect(shortcutName('a'.repeat(300), 'T').length).toBeLessThan(110)
    })

    test('the Linux entry cannot be broken by names or paths', () => {
        const text = desktopEntry('Game\nExec=evil', { file: '/opt/my "app"/100%/$x', args: ['--connect=xcloud_HALO'] }, '/i.png')
        expect(text.match(/^Exec=/gm)).toHaveLength(1)
        expect(text).toContain('Exec="/opt/my \\\\"app\\\\"/100%%/\\\\$x" "--connect=xcloud_HALO"\n')
        expect(text).toContain('Name=Game Exec=evil\n')
        expect(text).toContain('Icon=/i.png\n')
    })

    test('Linux: writes the file with its icon and can repeat it', () => {
        fs.mkdirSync(path.join(mockPaths.app, 'app', 'images'), { recursive: true })
        fs.writeFileSync(path.join(mockPaths.app, 'app', 'images', 'logo.png'), 'png')
        const environment = { platform: 'linux' as const, execPath: '/tmp/.mount/app', env: { APPIMAGE: '/opt/apps/X.AppImage' }, profile: '' }
        expect(createDesktopShortcut('HALO', 'Halo', environment)).toBe(true)
        expect(createDesktopShortcut('HALO', 'Halo', environment)).toBe(true)
        const text = fs.readFileSync(path.join(mockPaths.desktop, 'Halo (XenonStream).desktop'), 'utf8')
        expect(text).toContain('Exec="/opt/apps/X.AppImage" "--connect=xcloud_HALO"')
        expect(fs.existsSync(path.join(mockPaths.userData, 'shortcut-icon.png'))).toBe(true)
    })

    test('Windows: the portable build points at the real file', () => {
        const environment = { platform: 'win32' as const, execPath: 'C:\\T\\x.exe', env: { PORTABLE_EXECUTABLE_FILE: 'D:\\X.exe' }, profile: 'two' }
        expect(createDesktopShortcut('HALO', 'Halo', environment)).toBe(true)
        expect(mockWriteShortcut).toHaveBeenCalledWith(path.join(mockPaths.desktop, 'Halo (XenonStream).lnk'),
            expect.objectContaining({ target: 'D:\\X.exe', args: '--connect=xcloud_HALO --profile=two' }))
    })

    test('a bad title or a missing desktop makes nothing', () => {
        const environment = { platform: 'win32' as const, execPath: 'x', env: {}, profile: '' }
        expect(createDesktopShortcut('HALO" & calc', 'Halo', environment)).toBe(false)
        fs.rmSync(mockPaths.desktop, { recursive: true })
        expect(createDesktopShortcut('HALO', 'Halo', environment)).toBe(false)
        expect(mockWriteShortcut).not.toHaveBeenCalled()

        // Returns false instead of throwing if writing the Linux .desktop entry fails
        fs.writeFileSync(mockPaths.desktop, 'not-a-directory')
        expect(createDesktopShortcut('HALO', 'Halo', { platform: 'linux', execPath: '/opt/app', env: {}, profile: '' })).toBe(false)
    })
})
