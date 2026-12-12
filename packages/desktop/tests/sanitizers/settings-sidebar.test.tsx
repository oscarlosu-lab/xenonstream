let mockPathname = '/settings/home'

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
jest.mock('next/router', () => ({ useRouter: () => ({ pathname: mockPathname }) }))
jest.mock('next/link', () => ({
    __esModule: true,
    default: (props: Record<string, unknown>) => jest.requireActual('react').createElement('a', props),
}))

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import SettingsSidebar from '../../renderer/components/settings/sidebar'

// href of the link carrying `attribute`, or undefined when no link does.
function linkWith(attribute: string): string | undefined {
    const links = renderToStaticMarkup(<SettingsSidebar>content</SettingsSidebar>).match(/<a [^>]*>/g) ?? []
    const found = links.filter((link) => link.includes(attribute))
    expect(found.length).toBeLessThanOrEqual(1)
    return found[0]?.match(/href="([^"]*)"/)?.[1]
}

describe('Settings sidebar with a controller', () => {
    test('focus starts on the open tab and LB/RB point at its neighbours', () => {
        mockPathname = '/settings/input'
        expect(linkWith('data-gamepad-initial-focus')).toBe('/settings/input')
        expect(linkWith('data-gamepad-page-prev')).toBe('/settings/streaming')
        expect(linkWith('data-gamepad-page-next')).toBe('/settings/video')
    })

    test('the first and last tabs do not wrap around', () => {
        mockPathname = '/settings/home'
        expect(linkWith('data-gamepad-page-prev')).toBeUndefined()
        expect(linkWith('data-gamepad-page-next')).toBe('/settings/streaming')
        mockPathname = '/settings/debug'
        expect(linkWith('data-gamepad-page-prev')).toBe('/settings/webui')
        expect(linkWith('data-gamepad-page-next')).toBeUndefined()
    })

    test('every tab stays in the list', () => {
        const html = renderToStaticMarkup(<SettingsSidebar>content</SettingsSidebar>)
        expect(html.match(/<li/g)).toHaveLength(6)
        expect(html.match(/class="active"/g)).toHaveLength(1)
    })
})
