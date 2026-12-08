jest.mock('electron', () => ({}), { virtual: true })
jest.mock(
    'electron-store',
    () => jest.fn().mockImplementation(() => ({ get: jest.fn(), set: jest.fn(), delete: jest.fn() })),
    { virtual: true },
)

import { parseKeepaliveDisconnect } from '../../shared/disconnectReason'
import { compareTitleNames, extractProductDetails } from '../../main/helpers/titlemanager'
import { isStreamingTokenExpired } from '../../main/helpers/tokenrefresh'
import { shouldRestoreTinyWindowSize } from '../../main/helpers/create-window'
import { CAS_FRAGMENT_SHADER, FSR1_EASU_FRAGMENT_SHADER } from '../../lib/videoUpscaler'

describe('GitHub quickwins & upstream hardening', () => {
    test('parseKeepaliveDisconnect classifies xCloud serverInitiatedDisconnect codes', () => {
        expect(parseKeepaliveDisconnect({})).toEqual({ disconnected: false, reason: 'Unknown' })
        expect(parseKeepaliveDisconnect({ reason: 'KickForOutOfStreamingTime' })).toEqual({
            disconnected: true,
            reason: 'KickForOutOfStreamingTime',
            rawReason: 'KickForOutOfStreamingTime',
        })
        expect(parseKeepaliveDisconnect({ serverInitiatedDisconnect: { reason: 'KickByNewSession' } })).toEqual({
            disconnected: true,
            reason: 'KickByNewSession',
            rawReason: 'KickByNewSession',
        })
        expect(parseKeepaliveDisconnect({ disconnectReason: 'KickForBeingIdle' })).toEqual({
            disconnected: true,
            reason: 'KickForBeingIdle',
            rawReason: 'KickForBeingIdle',
        })
        expect(parseKeepaliveDisconnect({ serverInitiatedDisconnect: true })).toEqual({
            disconnected: true,
            reason: 'Unknown',
        })
    })

    test('extractProductDetails supports flat, product, and productInfo schemas', () => {
        expect(extractProductDetails(null)).toBeUndefined()
        expect(extractProductDetails({ product: { StoreId: '9N1', ProductTitle: 'Halo' } })).toEqual({
            StoreId: '9N1',
            ProductTitle: 'Halo',
        })
        expect(extractProductDetails({ productInfo: { XCloudTitleId: 'T1', ProductTitle: 'Forza' } })).toEqual({
            XCloudTitleId: 'T1',
            ProductTitle: 'Forza',
        })
        expect(extractProductDetails({ StoreId: '9N2', ProductTitle: 'Gears' })).toEqual({
            StoreId: '9N2',
            ProductTitle: 'Gears',
        })
    })

    test('compareTitleNames sorts naturally with shared Intl.Collator', () => {
        const sorted = ['Halo 10', 'Halo 2', 'Forza'].sort(compareTitleNames)
        expect(sorted).toEqual(['Forza', 'Halo 2', 'Halo 10'])
    })

    test('isStreamingTokenExpired checks expiration and skew safely', () => {
        const now = 1_700_000_000_000
        expect(isStreamingTokenExpired(undefined, now)).toBe(false)
        expect(isStreamingTokenExpired({ data: {} }, now)).toBe(false)
        expect(isStreamingTokenExpired({ data: { expiration: new Date(now - 1000).toISOString() } }, now)).toBe(true)
        expect(isStreamingTokenExpired({ data: { expiration: new Date(now + 30_000).toISOString() } }, now, 60_000)).toBe(true)
        expect(isStreamingTokenExpired({ data: { expiration: new Date(now + 300_000).toISOString() } }, now, 60_000)).toBe(false)
    })

    test('shouldRestoreTinyWindowSize detects Mutter 1x1 collapsed windows', () => {
        expect(shouldRestoreTinyWindowSize(1, 1)).toBe(true)
        expect(shouldRestoreTinyWindowSize(16, 16)).toBe(true)
        expect(shouldRestoreTinyWindowSize(1280, 800)).toBe(false)
    })

    test('CAS and FSR1 shaders use Rec. 709 luma and NaN guard', () => {
        expect(CAS_FRAGMENT_SHADER).toContain('vec3(0.2126, 0.7152, 0.0722)')
        expect(CAS_FRAGMENT_SHADER).toContain('max(maxL, 1e-4)')
        expect(FSR1_EASU_FRAGMENT_SHADER).toContain('vec3(0.2126, 0.7152, 0.0722)')
    })
})
