// Maps legacy language filenames to their canonical BCP-47 locale codes
// so existing user settings survive language file renames without falling back to English.
export const LEGACY_LANGUAGE_MAP: Record<string, string> = {
    Greenlight_Spanish: 'es-ES',
}

export function normalizeLanguageCode(language?: string): string | undefined {
    if (!language) {
        return language
    }
    return LEGACY_LANGUAGE_MAP[language] ?? language
}

export const RTL_LANGUAGE_PREFIXES = ['ar', 'he', 'fa', 'ur'] as const

export function isRtlLanguage(language?: string): boolean {
    if (!language) {
        return false
    }
    const prefix = language.toLowerCase().split('-')[0]
    for (let i = 0; i < RTL_LANGUAGE_PREFIXES.length; i++) {
        if (RTL_LANGUAGE_PREFIXES[i] === prefix) {
            return true
        }
    }
    return false
}

export function resolveSystemLanguage(
    available: string[],
    systemLanguages: string[],
    fallback = 'en-US',
): string {
    for (let i = 0; i < systemLanguages.length; i++) {
        const raw = (systemLanguages[i] || '').toLowerCase()
        if (!raw) {
            continue
        }
        const wanted = raw === 'zh-hans' || raw === 'zh-sg' || raw.startsWith('zh-hans-') ? 'zh-cn' : raw
        const match = available.find((code) => code.toLowerCase() === wanted)
            || available.find((code) => code.toLowerCase().split('-')[0] === wanted.split('-')[0])
        if (match) {
            return match
        }
    }
    return fallback
}

export function resolveAvailableLanguage(
    preferred: string | undefined,
    available: string[],
    systemLanguages: string[],
    fallback = 'en-US',
): string {
    const normalized = normalizeLanguageCode(preferred)
    if (normalized && available.includes(normalized)) {
        return normalized
    }

    return resolveSystemLanguage(available, systemLanguages, fallback)
}
