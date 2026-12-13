import fs from 'node:fs'
import path from 'node:path'
import {
    actionOnClosed,
    canRetry,
    causeFromServerReason,
    causeFromStartError,
    formatEndDetails,
    streamEndMessageKey,
    STREAM_RECOVERY_TIMEOUT_MS,
    type StreamEndCause,
} from '../../shared/streamEnd'

const CAUSES: StreamEndCause[] = ['outOfTime', 'newSession', 'idle', 'serverEnded', 'connectionLost', 'startFailed', 'notIncluded', 'consoleOffline']

describe('stream end: what the user is told', () => {
    test('server kick reasons map to their own message', () => {
        expect(causeFromServerReason('KickForOutOfStreamingTime')).toBe('outOfTime')
        expect(causeFromServerReason('KickByNewSession')).toBe('newSession')
        expect(causeFromServerReason('KickForBeingIdle')).toBe('idle')
        expect(causeFromServerReason('Unknown')).toBe('serverEnded')
    })

    test('a game outside the account has its own message', () => {
        expect(causeFromStartError({ name: 'NoEntitlement', message: 'x' })).toBe('notIncluded')
        expect(causeFromStartError({ status: 500 })).toBe('startFailed')
        expect(causeFromStartError(undefined)).toBe('startFailed')
    })

    test('retry is offered unless it cannot help', () => {
        expect(canRetry('outOfTime')).toBe(false)
        expect(canRetry('notIncluded')).toBe(false)
        for (const cause of CAUSES.filter((c) => c !== 'outOfTime' && c !== 'notIncluded')) {
            expect(canRetry(cause)).toBe(true)
        }
    })

    test('a closed connection shows the notice unless the user asked to leave', () => {
        expect(actionOnClosed(false, false)).toBe('dialog')
        expect(actionOnClosed(false, true)).toBe('leave')
        expect(actionOnClosed(true, false)).toBe('none')
        expect(actionOnClosed(true, true)).toBe('none')
    })

    test('recovery waits long enough for a short drop, but not forever', () => {
        expect(STREAM_RECOVERY_TIMEOUT_MS).toBeGreaterThanOrEqual(5000)
        expect(STREAM_RECOVERY_TIMEOUT_MS).toBeLessThanOrEqual(30000)
    })
})

describe('stream end: error details', () => {
    test('session error details read as [code] message', () => {
        expect(formatEndDetails({ code: 'WNSError', message: 'WaitingForServerToRegister' })).toBe('[WNSError] WaitingForServerToRegister')
    })

    test('strings, errors and plain objects are kept on one short line', () => {
        expect(formatEndDetails('  line one\n line two ')).toBe('line one line two')
        expect(formatEndDetails(new Error('boom'))).toBe('boom')
        expect(formatEndDetails({ other: 500 })).toBe('{"other":500}')
        const long = formatEndDetails('x'.repeat(500), 40)
        expect(long).toHaveLength(40)
        expect(long?.endsWith('…')).toBe(true)
    })

    test('a refused request shows its status and reason, never its address', () => {
        expect(formatEndDetails({ status: 500 })).toBe('HTTP 500')
        expect(formatEndDetails({ url: 'host/v5/sessions/abc', status: 404, body: '<html>' })).toBe('HTTP 404')
        expect(formatEndDetails({ url: 'host/v5/sessions/abc', status: 403, body: '{"code":"NoQuota","message":"No time left"}' })).toBe('HTTP 403: NoQuota No time left')
        expect(formatEndDetails({ url: 'host/v5/sessions/abc', status: 401, body: { message: 'Expired' } })).toBe('HTTP 401: Expired')
        expect(formatEndDetails({ status: 400, body: 'null' })).toBe('HTTP 400')
    })

    test('nothing useful gives no details line', () => {
        expect(formatEndDetails(undefined)).toBeUndefined()
        expect(formatEndDetails(null)).toBeUndefined()
        expect(formatEndDetails('   ')).toBeUndefined()
        expect(formatEndDetails({})).toBeUndefined()
    })

    test('circular objects do not throw', () => {
        const loop: Record<string, unknown> = {}
        loop.self = loop
        expect(() => formatEndDetails(loop)).not.toThrow()
    })
})

describe('stream end: translations', () => {
    const dir = path.join(__dirname, '../../renderer/languages')
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'))

    test('all 16 languages have every message, title and button', () => {
        expect(files).toHaveLength(16)
        for (const file of files) {
            const tr = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')).translation
            for (const cause of CAUSES) {
                const [group, key] = streamEndMessageKey(cause).split('.')
                expect([file, cause, typeof tr[group]?.[key]]).toEqual([file, cause, 'string'])
            }
            for (const key of ['title', 'recovering', 'retry', 'back']) {
                expect([file, key, typeof tr.streamEnd?.[key]]).toEqual([file, key, 'string'])
            }
            expect(typeof tr.errors?.details).toBe('string')
        }
    })
})
