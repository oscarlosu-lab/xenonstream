import { EventEmitter } from 'events'
import { keepTvZoom } from '../../main/helpers/tvDisplay'
import { tvZoomFactor } from '../../shared/tvZoom'

function fakeWindow(size = [3840, 2160]) {
    const webContents = Object.assign(new EventEmitter(), { setZoomFactor: jest.fn() })
    return Object.assign(new EventEmitter(), {
        webContents, size,
        isDestroyed: () => false,
        getContentSize() { return this.size },
    })
}

describe('TV mode zoom', () => {
    it('enlarges only screens above 1080p that the system does not scale', () => {
        expect(tvZoomFactor(3840, 2160)).toBe(2)
        expect(tvZoomFactor(2560, 1440)).toBe(1.33)
        expect(tvZoomFactor(1920, 1080)).toBe(1)
        expect(tvZoomFactor(1280, 800)).toBe(1)
        expect(tvZoomFactor(3440, 1440)).toBe(1.33)
        expect(tvZoomFactor(15360, 8640)).toBe(4)
        expect(tvZoomFactor(0, 0)).toBe(1)
        expect(tvZoomFactor(NaN, 1080)).toBe(1)
    })

    it('follows the window in TV mode and goes back to normal when it is turned off', () => {
        const win = fakeWindow()
        let on = true
        const zoom = keepTvZoom(win as any, () => on)
        win.webContents.emit('did-finish-load')
        expect(win.webContents.setZoomFactor).toHaveBeenLastCalledWith(2)
        win.size = [1280, 800]
        win.emit('resize')
        expect(win.webContents.setZoomFactor).toHaveBeenLastCalledWith(1)
        win.size = [3840, 2160]
        win.emit('resize')
        on = false
        zoom.refresh()
        expect(win.webContents.setZoomFactor).toHaveBeenLastCalledWith(1)
    })

    it('never touches the zoom of who does not use TV mode', () => {
        const win = fakeWindow()
        keepTvZoom(win as any, () => false).refresh()
        win.emit('resize')
        win.webContents.emit('did-finish-load')
        expect(win.webContents.setZoomFactor).not.toHaveBeenCalled()
    })
})
