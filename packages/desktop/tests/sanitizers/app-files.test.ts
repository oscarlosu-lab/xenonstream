import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveAppFile } from '../../main/helpers/appFiles'

// A copy of the exported renderer layout (next export) that the app:// protocol serves.
const PAGES = [
    'home.html', '404.html', 'profile.html', 'profile/[xuid].html',
    'settings/streaming.html', 'stream/[serverid].html',
    'xcloud/library.html', 'xcloud/info/[titleid].html',
    '_next/static/chunks/main.js', '_next/static/chunks/main.js.map', 'images/logo.png',
]

describe('app:// file resolution (reload of any page)', () => {
    let root: string
    const rel = (file: string | undefined) => file === undefined ? undefined : path.relative(root, file).split(path.sep).join('/')
    const resolve = async (pathname: string) => rel(await resolveAppFile(root, pathname))

    beforeAll(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'xs-app-'))
        for (const page of PAGES) {
            fs.mkdirSync(path.dirname(path.join(root, page)), { recursive: true })
            fs.writeFileSync(path.join(root, page), page)
        }
    })
    afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

    test('the start URL and real files are served as they are', async () => {
        expect(await resolve('/home.html')).toBe('home.html')
        expect(await resolve('/_next/static/chunks/main.js')).toBe('_next/static/chunks/main.js')
        expect(await resolve('/images/logo.png')).toBe('images/logo.png')
    })

    test('clean URLs left by in-app navigation find their page', async () => {
        expect(await resolve('/home')).toBe('home.html')
        expect(await resolve('/xcloud/library')).toBe('xcloud/library.html')
        expect(await resolve('/settings/streaming')).toBe('settings/streaming.html')
        expect(await resolve('/profile')).toBe('profile.html')
    })

    test('dynamic routes find their [param] page', async () => {
        expect(await resolve('/stream/xcloud_9NBLGGH4R315')).toBe('stream/[serverid].html')
        expect(await resolve('/stream/F4000ABCDEF')).toBe('stream/[serverid].html')
        expect(await resolve('/xcloud/info/9NBLGGH4R315')).toBe('xcloud/info/[titleid].html')
        expect(await resolve('/profile/2533274812345678')).toBe('profile/[xuid].html')
        expect(await resolve('/stream/xcloud_1.html')).toBe('stream/[serverid].html')
    })

    test('unknown pages fall back to the start page instead of a blank window', async () => {
        expect(await resolve('/')).toBe('home.html')
        expect(await resolve('/xcloud')).toBe('home.html')
        expect(await resolve('/does/not/exist')).toBe('home.html')
    })

    test('missing assets and paths outside the folder are refused', async () => {
        expect(await resolve('/_next/static/chunks/gone.js')).toBeUndefined()
        expect(await resolve('/images/missing.png')).toBeUndefined()
        expect(await resolve('/../secret.txt')).toBeUndefined()
        expect(await resolve('/%2e%2e/%2e%2e/secret.txt')).toBeUndefined()
        expect(await resolve('/%E0%A4%A')).toBeUndefined()
    })
})
