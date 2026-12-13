import fs from 'node:fs'
import path from 'node:path'

// Software centres (and `flatpak list`) show the newest <release> of the metainfo
// as the app version, so it has to follow package.json on every version bump.
const root = path.join(__dirname, '..', '..')
const metainfo = fs.readFileSync(path.join(root, 'flatpak', 'io.github.oscarlosu_lab.xenonstream.metainfo.xml'), 'utf8')
const pkgVersion: string = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version

// AppStream sorts "~" before the release, so 1.4.0~rc.1 comes before 1.4.0.
const toAppStream = (version: string) => version.replace('-', '~')
const releases = [...metainfo.matchAll(/<release version="([^"]+)" date="(\d{4}-\d{2}-\d{2})"([^>]*)>/g)]
    .map(([, version, date, rest]) => ({ version, date, development: rest.includes('type="development"') }))

describe('Flatpak metainfo', () => {
    it('lists the package.json version as its newest release', () => {
        expect(releases[0]?.version).toBe(toAppStream(pkgVersion))
    })

    it('marks a pre-release as a development release', () => {
        expect(releases[0]?.development).toBe(pkgVersion.includes('-'))
    })

    it('lists releases newest first', () => {
        const dates = releases.map(r => r.date)
        expect(dates).toEqual([...dates].sort().reverse())
    })
})
