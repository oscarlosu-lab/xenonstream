// Link to a game's page in the Xbox Store on the web. Purchases happen there, never in the app.

const STORE_ID_PATTERN = /^[A-Z0-9]{12}$/

/** URL-friendly name used by the store (the store only needs the id; the name keeps the link readable). */
export function storeSlug(title: unknown): string {
    const slug = String(title ?? '')
        .replace(/[\u2122\u00ae\u00a9]/g, '')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 80)
    return slug === '' ? 'game' : slug
}

/** Store page for a catalog entry, or '' when the entry has no valid store id. */
export function storeUrl(storeId: unknown, title: unknown, language?: string): string {
    const id = typeof storeId === 'string' ? storeId.trim().toUpperCase() : ''
    if (!STORE_ID_PATTERN.test(id)) {
        return ''
    }
    const locale = typeof language === 'string' && /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(language) ? language + '/' : ''
    return `https://www.xbox.com/${ locale }games/store/${ storeSlug(title) }/${ id }`
}
