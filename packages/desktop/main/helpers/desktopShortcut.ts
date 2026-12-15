import fs from 'fs'
import path from 'path'
import { app, shell } from 'electron'
import { launchTarget, LaunchEnvironment, LaunchTarget } from './instanceProfile'

const APP_SUFFIX = ' (XenonStream)'
const MAX_NAME_LENGTH = 80

/** Inside Flatpak the desktop folder is out of reach, and macOS has no shortcut file of this kind. */
export function canCreateShortcut(platform: string, env: Record<string, string | undefined>): boolean {
    return platform === 'win32' || (platform === 'linux' && !env.FLATPAK_ID)
}

/** Text in one line, without control characters. */
function oneLine(value: unknown): string {
    return String(value ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * Name of the shortcut. It carries the app name: a shortcut of the same game made by another store or launcher
 * must not be replaced.
 */
export function shortcutName(gameName: unknown, titleId: string): string {
    const clean = oneLine(gameName).replace(/[<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').trim()
    const short = Array.from(clean).slice(0, MAX_NAME_LENGTH).join('').trim().replace(/^\.+/, '')
    return (short || titleId) + APP_SUFFIX
}

/** One argument of `Exec`: quoted, then escaped again as a value of the file. `%` starts a field code. */
function execArgument(value: string): string {
    const quoted = `"${value.replace(/(["\\$`])/g, '\\$1')}"`
    return quoted.replace(/\\/g, '\\\\').replace(/%/g, '%%')
}

export function desktopEntry(name: string, target: LaunchTarget, icon: string): string {
    const value = (text: string) => oneLine(text).replace(/\\/g, '\\\\')
    return [
        '[Desktop Entry]',
        'Type=Application',
        'Version=1.0',
        `Name=${value(name)}`,
        `Exec=${[target.file, ...target.args].map(execArgument).join(' ')}`,
        ...(icon ? [`Icon=${value(icon)}`] : []),
        'Terminal=false',
        'Categories=Game;',
        '',
    ].join('\n')
}

/** The icon inside the app is not reachable for the desktop (AppImage, asar), so a copy is kept with the user data. */
function shortcutIcon(): string {
    const icon = path.join(app.getPath('userData'), 'shortcut-icon.png')
    try {
        fs.writeFileSync(icon, fs.readFileSync(path.join(app.getAppPath(), 'app', 'images', 'logo.png')))
        return icon
    } catch {
        return fs.existsSync(icon) ? icon : ''
    }
}

/** Puts a shortcut to a cloud game on the desktop. Answers false when it could not be made. */
export function createDesktopShortcut(titleId: unknown, gameName: unknown, environment: LaunchEnvironment): boolean {
    const target = launchTarget(titleId, environment)
    if (!target || !canCreateShortcut(environment.platform, environment.env)) {
        return false
    }
    const desktop = app.getPath('desktop')
    if (!fs.existsSync(desktop)) {
        return false
    }
    const name = shortcutName(gameName, String(titleId))

    if (environment.platform === 'win32') {
        return shell.writeShortcutLink(path.join(desktop, `${name}.lnk`), {
            target: target.file,
            args: target.args.join(' '),
            cwd: path.dirname(target.file),
            description: name,
            icon: target.file,
            iconIndex: 0,
        })
    }

    try {
        const file = path.join(desktop, `${name}.desktop`)
        fs.writeFileSync(file, desktopEntry(name, target, shortcutIcon()), { mode: 0o755 })
        // `mode` only applies to new files
        fs.chmodSync(file, 0o755)
        return true
    } catch {
        return false
    }
}
