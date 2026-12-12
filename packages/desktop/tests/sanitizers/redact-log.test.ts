import { HIDDEN, redactLog, redactText } from '../../shared/redactLog'

const KEY = 'SECRETVALUE'

describe('redactLog', () => {
    it('hides keys in objects and keeps the rest', () => {
        const tokens = { xCloudToken: { data: { gsToken: KEY } }, data: { gsToken: KEY, market: 'ES', uhs: KEY }, lpt: KEY, isTokenValid: true, missingToken: undefined }
        const result = redactLog(tokens)
        expect(JSON.stringify(result)).not.toContain(KEY)
        expect(result).toMatchObject({ xCloudToken: HIDDEN, data: { gsToken: HIDDEN, market: 'ES' }, isTokenValid: true })
        expect(tokens.data.gsToken).toBe(KEY)
    })

    it('hides keys in JSON text, even stringified twice', () => {
        const once = JSON.stringify({ a: 1, refresh_token: KEY, market: 'ES' }, null, 2)
        const twice = JSON.stringify({ body: JSON.stringify({ gsToken: KEY, market: 'ES' }), headers: { 'set-cookie': [KEY, KEY] } })
        for (const text of [once, twice, JSON.stringify(twice)]) {
            expect(redactText(text)).not.toContain(KEY)
            expect(redactText(text)).toContain('market')
        }
        expect(JSON.parse(redactText(once))).toEqual({ a: 1, refresh_token: HIDDEN, market: 'ES' })
    })

    it('hides keys in headers, links and bare web tokens', () => {
        for (const text of [`Bearer ${KEY}`, `XBL3.0 x=123;${KEY}`, `https://x.y/link?otc=${KEY}&a=1`, `refresh_token=${KEY}`, `eyJhbGciOiJ9abc.${KEY}.sig`]) {
            expect(redactText(text)).not.toContain(KEY)
        }
    })

    it('keeps errors readable and handles circular data', () => {
        const error = Object.assign(new Error(`Failed: {"token":"${KEY}"}`), { status: 401 })
        const result = redactLog(error) as { error: string; status: number }
        expect(result.status).toBe(401)
        expect(result.error).toContain('Failed')
        expect(result.error).not.toContain(KEY)

        const loop: Record<string, unknown> = { name: 'x' }
        loop.self = loop
        const copy = redactLog(loop) as Record<string, unknown>
        expect(copy.self).toBe(copy)
    })

    it('does not change ordinary messages', () => {
        const text = 'get(/v5/sessions/cloud/ABC/state) resolve: 200 {"state":"Provisioned","errorDetails":null}'
        expect(redactText(text)).toBe(text)
        expect(redactLog(42)).toBe(42)
        expect(redactLog(null)).toBe(null)
    })
})
