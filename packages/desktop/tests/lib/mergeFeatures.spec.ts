import { mergeFeatures } from '../../main/helpers/instanceProfile'

describe('mergeFeatures', () => {
    it('keeps the features of the app when the user passes none', () => {
        expect(mergeFeatures(['A', 'B'], '')).toBe('A,B')
    })

    it('adds what the user passes, once', () => {
        expect(mergeFeatures(['A', 'B'], 'B, VaapiOnNvidiaGPUs,')).toBe('A,B,VaapiOnNvidiaGPUs')
    })
})
