const showMessageBox = jest.fn()
jest.mock('electron', () => ({ dialog: { showMessageBox: (...args: unknown[]) => showMessageBox(...args) } }))

import { noticeAnswered, noticeReceived, NOTICE_PAGE_TIMEOUT_MS, showAppNotice } from '../../main/helpers/notice'

describe('messages of the main process', () => {
    const send = jest.fn()
    const owner = { _mainWindow: { isDestroyed: () => false, webContents: { send } } }
    const question = { message: 'New version', confirmLabel: 'Install', closeLabel: 'Later' }

    beforeEach(() => {
        jest.useFakeTimers()
        send.mockReset()
        showMessageBox.mockReset().mockResolvedValue({ response: 0 })
    })
    afterEach(() => jest.useRealTimers())

    const sentId = () => send.mock.calls[0][1].data.id as string

    it('asks the page and returns what the user chose', async () => {
        const answer = showAppNotice(owner, question)
        expect(send).toHaveBeenCalledWith('app', { action: 'onNotice', id: 0, data: { id: expect.any(String), ...question } })
        noticeReceived(sentId())
        jest.advanceTimersByTime(NOTICE_PAGE_TIMEOUT_MS * 4)
        expect(send).toHaveBeenCalledTimes(1)
        noticeAnswered(sentId(), true)
        await expect(answer).resolves.toBe(true)
        expect(showMessageBox).not.toHaveBeenCalled()
        expect(jest.getTimerCount()).toBe(0)
    })

    it('only an explicit yes counts, and unknown ids are ignored', async () => {
        const answer = showAppNotice(owner, question)
        noticeAnswered('someone-else', true)
        noticeAnswered(undefined, true)
        noticeAnswered(sentId(), 'yes')
        await expect(answer).resolves.toBe(false)
    })

    it('keeps trying while the page loads, then uses the native dialog', async () => {
        const answer = showAppNotice(owner, question)
        jest.advanceTimersByTime(NOTICE_PAGE_TIMEOUT_MS)
        await expect(answer).resolves.toBe(true)
        expect(send.mock.calls.length).toBeGreaterThan(10)
        expect(showMessageBox).toHaveBeenCalledTimes(1)
        expect(jest.getTimerCount()).toBe(0)
    })

    it('uses the native dialog without a window; a plain message never confirms', async () => {
        await expect(showAppNotice(undefined, { message: 'Error', closeLabel: 'Close' })).resolves.toBe(false)
        await expect(showAppNotice({ _mainWindow: { ...owner._mainWindow, isDestroyed: () => true } }, question)).resolves.toBe(true)
        expect(send).not.toHaveBeenCalled()
    })
})
