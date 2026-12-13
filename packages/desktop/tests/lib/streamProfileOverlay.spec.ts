import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const saved: any[] = []
const route = { pathname: '/stream/[serverid]', query: { serverid: 'xcloud_HALO' } as Record<string, string> }

jest.mock('next/router', () => ({ useRouter: () => route }))
jest.mock('../../renderer/lib/ipc', () => ({
    __esModule: true,
    default: { send: (_channel: string, _action: string, data: any) => {
        saved.push(data)
        return Promise.resolve(data)
    } },
}))
jest.mock('../../renderer/lib/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }))
jest.mock('../../renderer/context/userContext.defaults', () => {
    const actual = jest.requireActual('../../renderer/context/userContext.defaults')
    return { defaultSettings: { ...actual.defaultSettings, xcloud_bitrate: 20480, stream_title_profiles: { HALO: 'datasaver' } } }
})

import { useSettings, UserProvider } from '../../renderer/context/userContext'

function readContext(): any {
    let context: any
    const Probe = () => {
        context = useSettings()
        return null
    }
    renderToStaticMarkup(React.createElement(UserProvider, null, React.createElement(Probe)))
    return context
}

describe('Settings context with a game profile', () => {
    beforeEach(() => {
        route.pathname = '/stream/[serverid]'
        route.query = { serverid: 'xcloud_HALO' }
    })

    test('the stream of that game sees the profile, and saving another setting keeps the general values', () => {
        const { settings, setSettings } = readContext()
        expect(settings).toMatchObject({ xcloud_bitrate: 5120, stream_resolution: 720 })

        setSettings({ ...settings, stream_volume: 0.5 })
        expect(saved[saved.length - 1]).toMatchObject({ xcloud_bitrate: 20480, stream_resolution: 0, stream_volume: 0.5 })
    })

    test('other games, consoles and other pages see the general settings', () => {
        for (const [pathname, serverid] of [['/stream/[serverid]', 'xcloud_FORZA'], ['/stream/[serverid]', 'HALO'], ['/settings/streaming', 'xcloud_HALO']]) {
            route.pathname = pathname
            route.query = { serverid }
            expect(readContext().settings).toMatchObject({ xcloud_bitrate: 20480, stream_resolution: 0 })
        }
    })
})
