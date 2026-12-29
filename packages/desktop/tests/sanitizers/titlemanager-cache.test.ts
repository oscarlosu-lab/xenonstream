const storeInstances: Array<{ options: any; data: Record<string, any> }> = []

jest.mock('electron-store', () => ({
    __esModule: true,
    default: jest.fn((options?: any) => {
        const data: Record<string, any> = {}
        const instance = {
            options,
            data,
            path: options?.cwd ? `${options.cwd}/${options?.name || 'config'}.json` : undefined,
            get: jest.fn((key: string, def?: any) => (key in data ? data[key] : def)),
            set: jest.fn((key: string, value: any) => {
                data[key] = value
            }),
            delete: jest.fn((key: string) => {
                delete data[key]
            }),
        }
        storeInstances.push(instance)
        return instance
    }),
}))

import TitleManager from '../../main/helpers/titlemanager'

describe('TitleManager catalog-cache isolation', () => {
    beforeEach(() => {
        storeInstances.length = 0
    })

    it('uses a dedicated catalog-cache store in the same profile directory and migrates legacy cache from config.json', () => {
        const mainData: Record<string, any> = {
            xcloud_catalog_cache: {
                PROD1: { StoreId: 'PROD1', ProductTitle: 'Halo Infinite' },
            },
        }
        const mainStore = {
            path: '/tmp/profile-a/config.json',
            get: jest.fn((key: string, def?: any) => (key in mainData ? mainData[key] : def)),
            set: jest.fn((key: string, value: any) => {
                mainData[key] = value
            }),
            delete: jest.fn((key: string) => {
                delete mainData[key]
            }),
        }

        const manager = new TitleManager({ _store: mainStore, log: jest.fn() })

        expect(storeInstances).toHaveLength(1)
        expect(storeInstances[0].options).toEqual({
            name: 'catalog-cache',
            cwd: '/tmp/profile-a',
        })
        expect(manager._store.get('xcloud_catalog_cache')).toEqual({
            PROD1: { StoreId: 'PROD1', ProductTitle: 'Halo Infinite' },
        })
        expect(mainStore.delete).toHaveBeenCalledWith('xcloud_catalog_cache')
        expect(mainData.xcloud_catalog_cache).toBeUndefined()
    })

    it('matches lowercase productIds against uppercase StoreIds across cache, refresh, lookup, and mkb signals', async () => {
        const mainStore = {
            path: '/tmp/profile-case/config.json',
            get: jest.fn(() => undefined),
            set: jest.fn(),
            delete: jest.fn(),
        }
        const manager = new TitleManager({ _store: mainStore, log: jest.fn() })
        const sentBatches: string[][] = []
        manager._http.post = jest.fn(async (_host: string, _path: string, body: any) => {
            sentBatches.push(body.Products)
            return {
                Products: {
                    BSR9NLHVF1KL: {
                        StoreId: 'BSR9NLHVF1KL',
                        XCloudTitleId: 'DAYZ',
                        ProductTitle: 'DayZ',
                        Categories: ['Action & adventure'],
                    },
                },
            }
        }) as any

        await manager.setCloudTitles({
            results: [
                { titleId: 'DAYZ', details: { productId: 'bsr9nlhvf1kl', hasEntitlement: true } },
            ],
        })

        expect(sentBatches).toEqual([['BSR9NLHVF1KL']])
        expect(manager.findTitleByProductId('BSR9NLHVF1KL')?.titleId).toBe('DAYZ')
        expect(manager.findTitleByProductId('bsr9nlhvf1kl')?.titleId).toBe('DAYZ')
        expect(manager.findTitle('DAYZ')?.catalogDetails?.ProductTitle).toBe('DayZ')

        const cached = manager._store.get('xcloud_catalog_cache') as Record<string, any>
        expect(Object.keys(cached)).toEqual(['BSR9NLHVF1KL'])
        expect(cached.BSR9NLHVF1KL.StoreId).toBe('BSR9NLHVF1KL')

        const entries = manager.toCatalogEntries({ mkbProducts: new Set(['BSR9NLHVF1KL']) })
        expect(entries[0].supportsKbm).toBe(true)

        // Second load from cache should enrich immediately without waiting for network
        manager._http.post = jest.fn(async () => {
            throw new Error('offline')
        }) as any
        await manager.setCloudTitles({
            results: [
                { titleId: 'DAYZ', details: { productId: 'bsr9nlhvf1kl', hasEntitlement: true } },
            ],
        })
        expect(manager.findTitle('DAYZ')?.catalogDetails?.ProductTitle).toBe('DayZ')
        expect(Object.keys(manager._store.get('xcloud_catalog_cache') as Record<string, any>)).toEqual(['BSR9NLHVF1KL'])
    })
})
