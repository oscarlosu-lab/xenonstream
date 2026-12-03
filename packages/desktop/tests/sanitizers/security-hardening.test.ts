import fs from 'node:fs'
import path from 'node:path'
import { isAllowedExternalUrl, parseSafeExternalUrl } from '../../main/helpers/externalUrl'
import { getWebUiBindHost, isAllowedWebUiOrigin } from '../../main/helpers/webuiSecurity'
import { parseDevServerPort } from '../../main/helpers/devServerUrl'

describe('Security hardening', () => {
    describe('parseSafeExternalUrl / isAllowedExternalUrl', () => {
        test('accepts valid http and https URLs', () => {
            expect(parseSafeExternalUrl('https://microsoft.com/link')).toBe('https://microsoft.com/link')
            expect(parseSafeExternalUrl('  http://localhost:3000/home  ')).toBe('http://localhost:3000/home')
            expect(isAllowedExternalUrl('https://github.com/oscarlosu-lab/xenonstream')).toBe(true)
        })

        test('rejects dangerous schemes and invalid inputs', () => {
            expect(parseSafeExternalUrl('file:///C:/Windows/win.ini')).toBeNull()
            expect(parseSafeExternalUrl('javascript:alert(1)')).toBeNull()
            expect(parseSafeExternalUrl('cmd:calc')).toBeNull()
            expect(parseSafeExternalUrl('ms-msdt:/id PCWDiagnostic')).toBeNull()
            expect(parseSafeExternalUrl('')).toBeNull()
            expect(parseSafeExternalUrl('   ')).toBeNull()
            expect(parseSafeExternalUrl(null)).toBeNull()
            expect(parseSafeExternalUrl(123)).toBeNull()
            expect(isAllowedExternalUrl('file:///etc/passwd')).toBe(false)
        })
    })

    describe('WebUI bind host and origin validation', () => {
        test('defaults to 127.0.0.1 when allowLan is false', () => {
            expect(getWebUiBindHost(false)).toBe('127.0.0.1')
            expect(getWebUiBindHost(true)).toBe('0.0.0.0')
        })

        test('allows loopback or empty origins when allowLan is false and blocks external origins', () => {
            expect(isAllowedWebUiOrigin(undefined, 'localhost:9003', false)).toBe(true)
            expect(isAllowedWebUiOrigin('http://localhost:9003', 'localhost:9003', false)).toBe(true)
            expect(isAllowedWebUiOrigin('http://127.0.0.1:9003', '127.0.0.1:9003', false)).toBe(true)
            expect(isAllowedWebUiOrigin('https://evil.example.com', 'localhost:9003', false)).toBe(false)
            expect(isAllowedWebUiOrigin('not-a-url', 'localhost:9003', false)).toBe(false)
        })

        test('allows same-host origin when allowLan is true and blocks foreign origins', () => {
            expect(isAllowedWebUiOrigin('http://203.0.113.50:9003', '203.0.113.50:9003', true)).toBe(true)
            expect(isAllowedWebUiOrigin('https://evil.example.com', '203.0.113.50:9003', true)).toBe(false)
            expect(isAllowedWebUiOrigin('ftp://203.0.113.50:9003', '203.0.113.50:9003', true)).toBe(false)
        })
    })

    describe('parseDevServerPort', () => {
        test('accepts valid ports and defaults when empty', () => {
            expect(parseDevServerPort(undefined)).toBe(3000)
            expect(parseDevServerPort('')).toBe(3000)
            expect(parseDevServerPort('8888')).toBe(8888)
        })

        test('rejects out-of-range or malformed ports', () => {
            expect(() => parseDevServerPort('0')).toThrow('Invalid renderer dev-server port')
            expect(() => parseDevServerPort('70000')).toThrow('Invalid renderer dev-server port')
            expect(() => parseDevServerPort('8888@evil.com')).toThrow('Invalid renderer dev-server port')
            expect(() => parseDevServerPort('../foo')).toThrow('Invalid renderer dev-server port')
        })
    })

    describe('BrowserWindow security defaults', () => {
        test('create-window.ts enables sandbox, contextIsolation, and disables nodeIntegration', () => {
            const createWindowPath = path.resolve(__dirname, '../../main/helpers/create-window.ts')
            const content = fs.readFileSync(createWindowPath, 'utf8')
            expect(content).toMatch(/nodeIntegration:\s*false/)
            expect(content).toMatch(/contextIsolation:\s*true/)
            expect(content).toMatch(/sandbox:\s*true/)
        })
    })
})
