const showMessageBox = jest.fn()
jest.mock('electron', () => ({ dialog: { showMessageBox: (...args: unknown[]) => showMessageBox(...args) } }))

import { noticeAnswered, noticeReceived, NOTICE_PAGE_TIMEOUT_MS, showAppNotice, showAppNoticeChoice } from '../../main/helpers/notice'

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

    it('resolves to false and clears timers when the window closes before an answer', async () => {
        const listeners: Record<string, Array<(...args: any[]) => void>> = {}
        const emit = (ev: string, ...args: any[]) => (listeners[ev] || []).forEach((fn) => fn(...args))
        const mockOwner = {
            _mainWindow: {
                isDestroyed: () => false,
                on: (ev: string, fn: (...args: any[]) => void) => { (listeners[ev] ??= []).push(fn) },
                removeListener: (ev: string, fn: (...args: any[]) => void) => {
                    listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn)
                },
                webContents: { send },
            },
        }
        const answer = showAppNotice(mockOwner, question)
        noticeReceived(sentId())
        emit('closed')
        await expect(answer).resolves.toBe(false)
        expect(jest.getTimerCount()).toBe(0)
        expect(showMessageBox).not.toHaveBeenCalled()
    })

    it('resolves to dismissed when the window closes during showAppNoticeChoice', async () => {
        const listeners: Record<string, Array<(...args: any[]) => void>> = {}
        const emit = (ev: string, ...args: any[]) => (listeners[ev] || []).forEach((fn) => fn(...args))
        const mockOwner = {
            _mainWindow: {
                isDestroyed: () => false,
                on: (ev: string, fn: (...args: any[]) => void) => { (listeners[ev] ??= []).push(fn) },
                removeListener: (ev: string, fn: (...args: any[]) => void) => {
                    listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn)
                },
                webContents: { send },
            },
        }
        const answer = showAppNoticeChoice(mockOwner, { ...question, secondaryLabel: 'Skip' })
        noticeReceived(sentId())
        emit('closed')
        await expect(answer).resolves.toBe('dismissed')
    })

    it('maps native 3-button dialog response 2 to secondary', async () => {
        showMessageBox.mockResolvedValueOnce({ response: 2 })
        await expect(showAppNoticeChoice(undefined, { ...question, secondaryLabel: 'Skip' })).resolves.toBe('secondary')
    })

    it('re-delivers an unanswered notice after a main-frame page reload', async () => {
        const wcListeners: Record<string, Array<(...args: any[]) => void>> = {}
        const emitWc = (ev: string, ...args: any[]) => (wcListeners[ev] || []).forEach((fn) => fn(...args))
        const mockOwner = {
            _mainWindow: {
                isDestroyed: () => false,
                webContents: {
                    send,
                    on: (ev: string, fn: (...args: any[]) => void) => { (wcListeners[ev] ??= []).push(fn) },
                    removeListener: (ev: string, fn: (...args: any[]) => void) => {
                        wcListeners[ev] = (wcListeners[ev] || []).filter((f) => f !== fn)
                    },
                },
            },
        }
        const answer = showAppNotice(mockOwner, question)
        const id = sentId()
        noticeReceived(id)
        expect(send).toHaveBeenCalledTimes(1)

        // Simulate F5 / reload (main frame, non-in-place navigation)
        emitWc('did-start-navigation', {}, 'app://./home.html', false, true)
        jest.advanceTimersByTime(500)
        expect(send).toHaveBeenCalledTimes(2)

        noticeReceived(id)
        noticeAnswered(id, true)
        await expect(answer).resolves.toBe(true)
        expect(jest.getTimerCount()).toBe(0)
    })

    it('supports a 3-button notice choice including secondary skip', async () => {
        const answer = showAppNoticeChoice(owner, { ...question, secondaryLabel: 'Skip' })
        const id = sentId()
        noticeReceived(id)
        noticeAnswered(id, 'secondary')
        await expect(answer).resolves.toBe('secondary')
        expect(jest.getTimerCount()).toBe(0)
    })
})
