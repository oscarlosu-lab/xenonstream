// Steam (Steam Deck, Big Picture) exposes an on-screen keyboard through a steam:// URL.
// Windows shows its touch keyboard by itself when a text field gets focus in tablet mode.
export const STEAM_KEYBOARD_URL = 'steam://open/keyboard'

export function isSteamSession(env: Record<string, string | undefined>): boolean {
    return env.SteamDeck === '1' || env.SteamOS === '1' || Boolean(env.SteamAppId) || env.SteamTenfoot === '1'
}
