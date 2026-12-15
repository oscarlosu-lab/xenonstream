import { buildLaunchCommand, parseStartupFlags } from '../../main/helpers/instanceProfile'
import XboxWorker from '../../main/helpers/xboxWorker'
import { gpuVideoDecoding } from '../../renderer/lib/decoderInfo'
import { shouldHidePointer } from '../../shared/pointerVisibility'

describe('launch command of a cloud game', () => {
    const windows = { platform: 'win32', execPath: 'C:\\Program Files\\XenonStream\\XenonStream.exe', env: {}, profile: '' }

    test('Windows, and the portable build by its real file', () => {
        expect(buildLaunchCommand('HOLLOWKNIGHT', windows)).toBe('"C:\\Program Files\\XenonStream\\XenonStream.exe" --connect=xcloud_HOLLOWKNIGHT')
        expect(buildLaunchCommand('HALO', { ...windows, env: { PORTABLE_EXECUTABLE_FILE: 'D:\\x.exe' }, profile: 'second' }))
            .toBe('"D:\\x.exe" --connect=xcloud_HALO --profile=second')
    })

    test('Linux: package, AppImage and Flatpak', () => {
        const linux = { platform: 'linux', execPath: '/opt/a$b/app', env: {}, profile: '' }
        expect(buildLaunchCommand('HALO', linux)).toBe('"/opt/a\\$b/app" --connect=xcloud_HALO')
        expect(buildLaunchCommand('HALO', { ...linux, env: { APPIMAGE: '/opt/apps/My Apps/x.AppImage' } })).toBe('"/opt/apps/My Apps/x.AppImage" --connect=xcloud_HALO')
        expect(buildLaunchCommand('HALO', { ...linux, env: { FLATPAK_ID: 'a.b.c' } })).toBe('flatpak run a.b.c --connect=xcloud_HALO')
    })

    test('macOS opens the bundle', () => {
        expect(buildLaunchCommand('HALO', { platform: 'darwin', execPath: '/Applications/X.app/Contents/MacOS/X', env: {}, profile: '' }))
            .toBe('open -n "/Applications/X.app" --args --connect=xcloud_HALO')
    })

    test('never builds a command from an unsafe title', () => {
        for (const bad of ['', 'a b', 'a"b', 'a;b', '../x', undefined, 3]) {
            expect(buildLaunchCommand(bad, windows)).toBe('')
        }
    })

    test('the app understands its own command', () => {
        expect(parseStartupFlags(['app', '--connect=xcloud_HALO', '--profile=second'])).toMatchObject({ autoStream: 'xcloud_HALO', profile: 'second' })
    })
})

describe('friends list', () => {
    test('someone who is no longer a friend goes away, and a bad answer keeps the list', async () => {
        const answers: any[] = [{ data: { people: [{ xuid: '1' }, { xuid: '2' }] } }, { data: { people: [{ xuid: '2' }] } }, { data: {} }]
        const worker: any = Object.create(XboxWorker.prototype)
        worker._friends = {}
        worker._application = { log: jest.fn(), _webApi: { providers: { people: { getFriends: () => Promise.resolve(answers.shift()) } } } }
        await worker.updateFriends()
        expect(Object.keys(worker._friends)).toEqual(['1', '2'])
        await worker.updateFriends()
        expect(Object.keys(worker._friends)).toEqual(['2'])
        await worker.updateFriends()
        expect(Object.keys(worker._friends)).toEqual(['2'])
    })
})

describe('pointer while playing', () => {
    test('hides only when still, with a controller and nothing on screen', () => {
        const playing = { idleMs: 2000, mouseKeyboard: false, uiOpen: false }
        expect(shouldHidePointer(playing)).toBe(true)
        expect(shouldHidePointer({ ...playing, idleMs: 1999 })).toBe(false)
        expect(shouldHidePointer({ ...playing, mouseKeyboard: true })).toBe(false)
        expect(shouldHidePointer({ ...playing, uiOpen: true })).toBe(false)
    })
})

describe('video decoding on the graphics card', () => {
    const ask = (decodingInfo: any) => Object.defineProperty(globalThis.navigator, 'mediaCapabilities', { configurable: true, value: { decodingInfo } })
    afterAll(() => {
        delete (globalThis.navigator as any).mediaCapabilities
    })

    test('trusts the running decoder first, then asks for the same codec and size', async () => {
        const decodingInfo = jest.fn(() => Promise.resolve({ supported: true, powerEfficient: false }))
        ask(decodingInfo)
        expect(await gpuVideoDecoding({ powerEfficientDecoder: true }, 'H264', 1920, 1080)).toBe(true)
        expect(decodingInfo).not.toHaveBeenCalled()
        expect(await gpuVideoDecoding({}, 'H264', 1920, 1080)).toBe(false)
        expect(decodingInfo).toHaveBeenCalledWith(expect.objectContaining({ type: 'webrtc', video: expect.objectContaining({ contentType: 'video/H264', width: 1920, height: 1080 }) }))
    })

    test('says nothing when it cannot know', async () => {
        ask(() => Promise.reject(new Error('no')))
        expect(await gpuVideoDecoding(undefined, 'H264', 1920, 1080)).toBeNull()
        expect(await gpuVideoDecoding(undefined, '--', 0, 0)).toBeNull()
    })
})
