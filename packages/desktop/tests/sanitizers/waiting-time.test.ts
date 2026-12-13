import { formatWaitingTime, waitingTimeLine } from '../../shared/waitingTime'

const t = (key: string) => ({
    'streamWindow.timeHours': 'h',
    'streamWindow.timeMinutes': 'min',
    'streamWindow.timeSeconds': 's',
    'streamWindow.estimatedWaitingTimeMessage': 'Wait:',
    'streamWindow.itsTakingALittleLonger': 'Soon.',
}[key] ?? key)

describe('waiting time of the cloud queue', () => {
    it('leaves out the units that are zero', () => {
        expect(formatWaitingTime(3725, t)).toBe('1 h, 2 min, 5 s')
        expect(formatWaitingTime(60, t)).toBe('1 min')
        expect(formatWaitingTime(5.9, t)).toBe('5 s')
        expect(formatWaitingTime(0, t)).toBe('')
        expect(formatWaitingTime(NaN, t)).toBe('')
    })

    it('shows either the time or that it takes longer, never both', () => {
        expect(waitingTimeLine(60, t)).toBe('Wait: 1 min')
        expect(waitingTimeLine(0, t)).toBe('Soon.')
        expect(waitingTimeLine(-3, t)).toBe('Soon.')
    })
})
