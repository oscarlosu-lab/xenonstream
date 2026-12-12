import type { BrowserWindow } from 'electron'
import { tvZoomFactor } from '../../shared/tvZoom'

/**
 * Keeps the interface readable from a sofa while TV mode is on, also when the window or the screen changes size.
 * Outside TV mode the zoom is left alone: it belongs to the user. `refresh` applies a change of the setting.
 */
export function keepTvZoom(win: BrowserWindow, isTvMode: () => boolean): { refresh: () => void } {
    let applied = false
    const refresh = () => {
        if (win.isDestroyed()) return
        if (isTvMode()) {
            const [width, height] = win.getContentSize()
            win.webContents.setZoomFactor(tvZoomFactor(width, height))
            applied = true
        } else if (applied) {
            win.webContents.setZoomFactor(1)
            applied = false
        }
    }
    win.on('resize', refresh)
    win.webContents.on('did-finish-load', refresh)
    return { refresh }
}
