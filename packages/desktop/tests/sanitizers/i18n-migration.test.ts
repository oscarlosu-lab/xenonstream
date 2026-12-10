import fs from 'fs'
import path from 'path'
import { isRtlLanguage, normalizeLanguageCode, resolveAvailableLanguage } from '../../shared/languageMigration'

describe('i18n legacy language migration', () => {
    const available = ['en-US', 'es-ES', 'fr-FR', 'de-DE', 'it-IT']

    it('maps legacy Greenlight_Spanish to es-ES', () => {
        expect(normalizeLanguageCode('Greenlight_Spanish')).toBe('es-ES')
        expect(resolveAvailableLanguage('Greenlight_Spanish', available, ['en-US'])).toBe('es-ES')
    })

    it('preserves canonical locale codes and empty/undefined values', () => {
        expect(normalizeLanguageCode('fr-FR')).toBe('fr-FR')
        expect(normalizeLanguageCode('')).toBe('')
        expect(normalizeLanguageCode(undefined)).toBeUndefined()
    })

    it('falls back to system language prefix when preference is empty or unavailable', () => {
        expect(resolveAvailableLanguage('', available, ['es-MX'])).toBe('es-ES')
        expect(resolveAvailableLanguage(undefined, available, ['it'])).toBe('it-IT')
        expect(resolveAvailableLanguage('unknown-XX', available, ['fr-CA'])).toBe('fr-FR')
    })

    it('falls back to en-US when neither preference nor system locale matches', () => {
        expect(resolveAvailableLanguage('', available, ['sv-SE'])).toBe('en-US')
        expect(resolveAvailableLanguage('Greenlight_Spanish', ['en-US'], ['sv-SE'])).toBe('en-US')
    })

    it('keeps all 16 locale files nested strictly under translation with 0 BOM and 100% key parity', () => {
        const langDir = path.join(__dirname, '..', '..', 'renderer', 'languages')
        const files = fs.readdirSync(langDir).filter((f) => f.endsWith('.json')).sort()
        expect(files).toHaveLength(16)

        const requiredLocales = [
            'ar-SA.json', 'de-DE.json', 'en-US.json', 'es-ES.json',
            'fr-FR.json', 'hi-IN.json', 'id-ID.json', 'it-IT.json',
            'ja-JP.json', 'ko-KR.json', 'pl-PL.json', 'pt-BR.json',
            'ru-RU.json', 'tr-TR.json', 'uk-UA.json', 'zh-CN.json',
        ]
        expect(files).toEqual(requiredLocales)

        const collectLeaves = (obj: Record<string, any>, prefix = ''): string[] => {
            const out: string[] = []
            for (const key of Object.keys(obj).sort()) {
                const next = prefix ? `${prefix}.${key}` : key
                if (obj[key] && typeof obj[key] === 'object' && !Array.isArray(obj[key])) {
                    out.push(...collectLeaves(obj[key], next))
                } else {
                    out.push(next)
                }
            }
            return out
        }

        const enParsed = JSON.parse(fs.readFileSync(path.join(langDir, 'en-US.json'), 'utf8'))
        const enLeaves = collectLeaves(enParsed.translation)

        for (const file of files) {
            const raw = fs.readFileSync(path.join(langDir, file), 'utf8')
            expect(raw.startsWith('\uFEFF')).toBe(false)
            const parsed = JSON.parse(raw)
            expect(Object.keys(parsed)).toEqual(['translation'])
            expect(collectLeaves(parsed.translation)).toEqual(enLeaves)
        }

        expect(isRtlLanguage('ar-SA')).toBe(true)
        expect(isRtlLanguage('en-US')).toBe(false)
        expect(resolveAvailableLanguage('', ['en-US', 'zh-CN'], ['zh-Hans'])).toBe('zh-CN')
    })
})
