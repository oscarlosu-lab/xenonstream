import { averageNetwork, cloudRegions, rateNetwork, regionHosts, regionLabel, sortRegionResults, summarizeLatency } from '../../shared/networkTest'
import { testRegions } from '../../main/helpers/networkTest'

describe('cloudRegions', () => {
    test('keeps the regions of the account and marks the one in use', () => {
        expect(cloudRegions([{ name: 'UKSOUTH', isDefault: true }, { name: 'EASTUS2', isDefault: false }])).toEqual([
            { name: 'UKSOUTH', active: true, hosts: ['uksouth.api.cognitive.microsoft.com', 'uksouth-0.in.applicationinsights.azure.com'] },
            { name: 'EASTUS2', active: false, hosts: ['eastus2.api.cognitive.microsoft.com', 'eastus2-0.in.applicationinsights.azure.com'] },
        ])
    })

    test('leaves out broken and repeated entries', () => {
        expect(cloudRegions(undefined)).toEqual([])
        expect(cloudRegions('x')).toEqual([])
        expect(cloudRegions([null, {}, { name: 5 }, { name: 'B' }, { name: 'WESTUS' }, { name: 'WESTUS' }]).map(({ name }) => name)).toEqual(['WESTUS'])
    })

    test('a name cannot point the test at another server', () => {
        for (const name of ['evil.com/', 'evil.com#', 'a b', '../x', 'x@y', '']) {
            expect(regionHosts(name)).toEqual([])
        }
    })
})

describe('summarizeLatency', () => {
    test('uses the median, so one slow attempt does not count much', () => {
        expect(summarizeLatency([20, 22, 300, 21])).toEqual({ latencyMs: 21.5, jitterMs: 186.3, failed: 0, sent: 4 })
        expect(summarizeLatency([10, 30, 20])).toEqual({ latencyMs: 20, jitterMs: 15, failed: 0, sent: 3 })
    })

    test('counts failed attempts', () => {
        expect(summarizeLatency([null, 20, null])).toEqual({ latencyMs: 20, jitterMs: null, failed: 2, sent: 3 })
        expect(summarizeLatency([null, null])).toEqual({ latencyMs: null, jitterMs: null, failed: 2, sent: 2 })
        expect(summarizeLatency([])).toEqual({ latencyMs: null, jitterMs: null, failed: 0, sent: 0 })
    })
})

describe('rating and order', () => {
    test('the worst value decides', () => {
        expect(rateNetwork({ latencyMs: 20, jitterMs: 3, lossPercent: 0 })).toBe('good')
        expect(rateNetwork({ latencyMs: 20, jitterMs: 20 })).toBe('fair')
        expect(rateNetwork({ latencyMs: 20, jitterMs: 3, lossPercent: 5 })).toBe('poor')
        expect(rateNetwork({ latencyMs: 140 })).toBe('poor')
        expect(rateNetwork({ latencyMs: null, jitterMs: 1 })).toBeUndefined()
    })

    test('fastest first, no answer last', () => {
        const order = sortRegionResults([{ name: 'C', latencyMs: null }, { name: 'B', latencyMs: 40 }, { name: 'A', latencyMs: null }, { name: 'D', latencyMs: 10 }])
        expect(order.map((region) => region.name)).toEqual(['D', 'B', 'A', 'C'])
    })

    test('readable region names', () => {
        expect(regionLabel('WESTEUROPE')).toBe('West Europe')
        expect(regionLabel('EastUS2')).toBe('East US 2')
        expect(regionLabel('UKSOUTH')).toBe('UK South')
        expect(regionLabel('AUSTRALIASOUTHEAST')).toBe('Australia Southeast')
        expect(regionLabel('NORTHCENTRALUS')).toBe('North Central US')
        expect(regionLabel('SOUTHINDIA')).toBe('South India')
        expect(regionLabel('MOONBASE1')).toBe('MOONBASE1')
    })

    test('averages ignore missing values', () => {
        expect(averageNetwork([{ latencyMs: 10, jitterMs: null, lossPercent: 0, bitrateMbps: null, audioDelayMs: 40 }, { latencyMs: 30, jitterMs: 4, lossPercent: 1, bitrateMbps: 18, audioDelayMs: 60 }]))
            .toEqual({ latencyMs: 20, jitterMs: 4, lossPercent: 0.5, bitrateMbps: 18, audioDelayMs: 50 })
        expect(averageNetwork([])).toEqual({ latencyMs: null, jitterMs: null, lossPercent: null, bitrateMbps: null, audioDelayMs: null })
    })
})

describe('testRegions', () => {
    const region = (name: string, active = false) => ({ name, hosts: ['missing.' + name.toLowerCase(), name.toLowerCase() + '.example.com'], active })
    const pause = () => Promise.resolve()

    test('measures every region and keeps going when one fails', async () => {
        const times: Record<string, number | null> = { 'slow.example.com': 90, 'fast.example.com': 10, 'dead.example.com': null }
        const connect = jest.fn((address: string) => Promise.resolve(times[address]))
        const results = await testRegions([region('Slow', true), region('Dead'), region('Fast'), region('NoDns')], {
            lookup: (host) => host.startsWith('missing.') || host.startsWith('nodns') ? Promise.reject(new Error('ENOTFOUND')) : Promise.resolve(host),
            connect,
            pause,
        })
        expect(results.map(({ name, latencyMs, active }) => [name, latencyMs, active])).toEqual([
            ['Fast', 10, false], ['Slow', 90, true], ['Dead', null, false], ['NoDns', null, false],
        ])
        // 6 + 6 attempts, and only 2 on the region that does not answer
        expect(connect).toHaveBeenCalledTimes(14)
    })

    test('no more than three regions at a time', async () => {
        const open = new Set<string>()
        let most = 0
        const results = await testRegions(['A', 'B', 'C', 'D', 'E'].map((name) => region(name)), {
            lookup: (host) => Promise.resolve(host),
            connect: async (address) => {
                open.add(address)
                most = Math.max(most, open.size)
                await new Promise((resolve) => setTimeout(resolve, 1))
                open.delete(address)
                return 5
            },
            pause,
        })
        expect(results).toHaveLength(5)
        expect(most).toBe(3)
    })

    test('without regions there is nothing to measure', async () => {
        expect(await testRegions([])).toEqual([])
    })

    test('aborting stops remaining region probes immediately', async () => {
        const controller = new AbortController()
        const connect = jest.fn(async () => {
            controller.abort()
            return 12
        })
        const results = await testRegions(['A', 'B', 'C', 'D', 'E'].map((name) => region(name)), {
            lookup: (host) => Promise.resolve(host),
            connect,
            pause,
        }, controller.signal)
        expect(results.length).toBeLessThanOrEqual(3)
        expect(connect.mock.calls.length).toBeLessThanOrEqual(3)
    })
})

describe('testRegions request', () => {
    test('two requests at once share one measurement', async () => {
        jest.resetModules()
        const measure = jest.fn(() => new Promise((resolve) => setTimeout(() => resolve([]), 5)))
        jest.doMock('../../main/helpers/networkTest', () => ({ testRegions: measure }))
        jest.doMock('../../main/helpers/titlemanager', () => ({ __esModule: true, default: class {} }))
        const { default: IpcxCloud } = await import('../../main/ipc/xcloud')
        const ipc = new IpcxCloud({ _cloudRegions: [], log: () => undefined } as any)
        await expect(Promise.all([ipc.testRegions(), ipc.testRegions()])).resolves.toEqual([{ regions: [] }, { regions: [] }])
        expect(measure).toHaveBeenCalledTimes(1)
        await ipc.testRegions()
        expect(measure).toHaveBeenCalledTimes(2)
        await expect(ipc.cancelTestRegions()).resolves.toBe(true)
        ipc.destroy()
    })

    test('cancelling clears the in-flight promise so a new run starts fresh immediately', async () => {
        jest.resetModules()
        const resolvers: Array<(value: any[]) => void> = []
        const signals: AbortSignal[] = []
        const measure = jest.fn((_regions: any, _deps: any, signal: AbortSignal) => {
            signals.push(signal)
            return new Promise<any[]>((resolve) => {
                resolvers.push(resolve)
            })
        })
        jest.doMock('../../main/helpers/networkTest', () => ({ testRegions: measure }))
        jest.doMock('../../main/helpers/titlemanager', () => ({ __esModule: true, default: class {} }))
        const { default: IpcxCloud } = await import('../../main/ipc/xcloud')
        const ipc = new IpcxCloud({ _cloudRegions: [], log: () => undefined } as any)

        const firstRun = ipc.testRegions()
        await ipc.cancelTestRegions()
        expect(signals[0].aborted).toBe(true)

        const secondRun = ipc.testRegions()
        expect(measure).toHaveBeenCalledTimes(2)
        expect(signals[1].aborted).toBe(false)

        resolvers[0]([{ name: 'ABORTED' }])
        resolvers[1]([{ name: 'FRESH' }])
        await expect(firstRun).resolves.toEqual({ regions: [{ name: 'ABORTED' }] })
        await expect(secondRun).resolves.toEqual({ regions: [{ name: 'FRESH' }] })
        ipc.destroy()
    })
})
