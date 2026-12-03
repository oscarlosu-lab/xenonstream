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
})
