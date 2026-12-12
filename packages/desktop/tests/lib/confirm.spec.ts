import { askConfirm, askText, registerAskHost, showNotice, type AskRequest } from '../../renderer/lib/confirm'

describe('in-app questions', () => {
    const asked: AskRequest[] = []
    let unregister: () => void

    beforeEach(() => {
        asked.length = 0
        unregister = registerAskHost((request) => asked.push(request))
    })
    afterEach(() => unregister())

    it('resolves to true only when the user goes ahead', async () => {
        const yes = askConfirm('End?', 'End stream')
        const no = askConfirm('End?', 'End stream')
        expect(asked[0]).toMatchObject({ message: 'End?', confirmLabel: 'End stream' })
        expect(asked[0].text).toBeUndefined()
        asked[0].resolve('')
        asked[1].resolve(null)
        await expect(yes).resolves.toBe(true)
        await expect(no).resolves.toBe(false)
    })

    it('returns the text, or null when the user backs out', async () => {
        const named = askText('Name', 'Rename', 'Old', 40)
        const left = askText('Name', 'Rename', 'Old', 40)
        expect(asked[0]).toMatchObject({ text: 'Old', maxLength: 40 })
        asked[0].resolve('New')
        asked[1].resolve(null)
        await expect(named).resolves.toBe('New')
        await expect(left).resolves.toBeNull()
    })

    it('a notice with one button never confirms; with two it tells which', async () => {
        const plain = showNotice({ message: 'Error', detail: 'HTTP 500', closeLabel: 'Close' })
        const offer = showNotice({ message: 'New version', closeLabel: 'Later', confirmLabel: 'Install' })
        const left = showNotice({ message: 'New version', closeLabel: 'Later', confirmLabel: 'Install' })
        expect(asked[0]).toMatchObject({ notice: true, detail: 'HTTP 500', confirmLabel: 'Close', cancelLabel: undefined })
        expect(asked[1]).toMatchObject({ notice: true, confirmLabel: 'Install', cancelLabel: 'Later' })
        asked[0].resolve('')
        asked[1].resolve('')
        asked[2].resolve(null)
        await expect(plain).resolves.toBe(false)
        await expect(offer).resolves.toBe(true)
        await expect(left).resolves.toBe(false)
    })

    it('an old dialog going away does not take the new one with it', async () => {
        const later: AskRequest[] = []
        const removeLater = registerAskHost((request) => later.push(request))
        unregister()
        void askConfirm('End?', 'End stream')
        expect(later).toHaveLength(1)
        removeLater()
        await expect(askText('Name', 'Rename', 'Old')).resolves.toBeNull()
    })
})
