import IpcBase from './base'
import Application from '../application'
import TitleManager, { CatalogExtraSignals, hasNormalizedProductId, normalizeProductId } from '../helpers/titlemanager'
import { CatalogFeature, CatalogGeneration, CatalogInputFilter, CatalogLetter, CatalogPlayerMode, CatalogSort, OwnershipFilter } from '../../shared/catalogFilters'
import { testRegions } from '../helpers/networkTest'
import type { RegionResult } from '../../shared/networkTest'
import { addPlaySpan, CLOUD_USAGE_TICK_MS, monthKey, normalizeLedger, usedSecondsThisMonth } from '../../shared/cloudUsage'
import { deductPlayed, normalizeReading } from '../../shared/cloudTimeLeft'

const CLOUD_USAGE_STORE_KEY = 'cloud_usage'
// Part of the signed-in user: it goes away with the account.
const CLOUD_TIME_LEFT_STORE_KEY = 'user.cloudtimeleft'

interface getTitleArgs {
    titleId: string;
}


interface TitleListArgs {
    showNonEntitled?: boolean;
    onlyEntitled?: boolean;
}

export default class IpcxCloud extends IpcBase {

    _titleManager:TitleManager

    _titlesAreLoaded = false
    _titlesLoadPromise:Promise<void> | undefined

    _titles = []
    _entitledTitles = []
    _nonEntitledTitles = []
    _titlesLastUpdate = 0

    _recentTitles = []
    _recentTitlesLastUpdate = 0

    _newTitles = []
    _newTitlesLastUpdate = 0

    _mkbProducts = new Set<string>()
    _mkbProductsLastUpdate = 0
    private _waitEntries: Set<{ timeoutId: ReturnType<typeof setTimeout>; resolveCallback: (value: any) => void }> = new Set()
    private _isDestroyed = false
    private _regionTest: Promise<RegionResult[]> | undefined
    private _regionTestAbort: AbortController | undefined

    constructor(application:Application){
        super(application)

        this._titleManager = new TitleManager(application)
    }

    startUp(){
        this._application.log('Ipc:xCloud', 'Starting xCloud IPC Channel...')
    }

    onUserLoaded(){
        void this.loadTitles().catch((error) => {
            this._application.log('Ipc:xCloud', 'Could not preload titles:', error)
        })
    }

    /** The account went from the free-to-play games to the subscription, or the other way round. */
    onOfferingChanged(){
        void this.loadTitles(true).catch((error) => {
            this._application.log('Ipc:xCloud', 'Could not reload titles:', error)
        })
    }

    async monitorCatalogRefresh(catalogRefresh:Promise<void>):Promise<void>{
        try {
            await catalogRefresh
            this._application.log('Ipc:xCloud', 'Titlemanager has refreshed catalog metadata.')
        } catch(error) {
            this._application.log('Ipc:xCloud', 'Titlemanager could not refresh catalog metadata:', error)
        }
    }

    loadTitles(force = false):Promise<void>{
        if(this._titlesLoadPromise !== undefined){
            return this._titlesLoadPromise
        }

        if(this._titlesAreLoaded && !force){
            return Promise.resolve()
        }

        const xCloudApi = this._application._xCloudApi
        if(xCloudApi === undefined){
            return Promise.reject(new Error('Cannot load xCloud titles without a valid token'))
        }

        const request = xCloudApi.getTitles().then((titles:any) => {
            const allTitles = []
            const entitledTitles = []

            for(const item of Object.values(titles.results || {}) as any[]){
                if(item?.titleId){
                    allTitles.push(item.titleId)
                    if(item.details?.hasEntitlement || item.details?.isFreeInStore){
                        entitledTitles.push(item.titleId)
                    }
                } else {
                    this._application.log('Ipc:xCloud', 'Title found without a titleID:', item)
                }
            }

            // setCloudTitles creates the raw title records synchronously and then
            // enriches them in the background. Raw titles are sufficient to make
            // the library usable and must not be blocked by catalogue requests.
            const catalogRefresh = this._titleManager.setCloudTitles(titles)

            this._titles = allTitles
            this._entitledTitles = entitledTitles
            this._titlesLastUpdate = Date.now()
            this._titlesAreLoaded = true

            this._application.log('Ipc:xCloud', `Titlemanager has loaded ${allTitles.length} title records, ${entitledTitles.length} playable with this account.`)
            void this.monitorCatalogRefresh(catalogRefresh)
        }).finally(() => {
            this._titlesLoadPromise = undefined
        })

        this._titlesLoadPromise = request
        return request
    }

    // Returns the last played titles (stream titles)
    getRecentTitles(){
        return new Promise((resolve, reject) => {
            if(this._recentTitlesLastUpdate < Date.now() - 60*1000){
                this._application._xCloudApi.getRecentTitles().then((titles:any) => {
                    const returnTitles = []

                    for(const title in titles.results){
                        if(titles.results[title].titleId)
                            returnTitles.push(titles.results[title].titleId)
                        else
                            this._application.log('Ipc:xCloud', 'Title found without a titleID:', titles.results[title])
                    }

                    this._recentTitles = returnTitles
                    this._recentTitlesLastUpdate = Date.now()

                    resolve(returnTitles)
                }).catch((error) => {
                    reject(error)
                })

            } else {
                resolve(this._recentTitles)
            }
        })
    }

    async getTitles(args:TitleListArgs = {}){
        const onlyEntitled = args ? (args?.onlyEntitled !== false) : true

        if(this._titlesLastUpdate < Date.now() - 3600*1000){
            await this.loadTitles(true)
        } else if(!this._titlesAreLoaded){
            await this.loadTitles()
        }

        if(onlyEntitled){
            return this._entitledTitles.length > 0 ? this._entitledTitles : this._titleManager.getTitles(true)
        }

        return this.filterTitlesByEntitlement(this._titles, args?.showNonEntitled)
    }

    filterTitlesByEntitlement(titles, showNonEntitled = true){
        if(showNonEntitled)
            return titles

        return titles.filter((titleId) => !this._nonEntitledTitles.includes(titleId))
    }

    private async resolveLibraryExtras(filter?: { sort?: unknown; input?: unknown }): Promise<CatalogExtraSignals>{
        if(filter?.sort === 'recently_added' && this._newTitles.length === 0){
            try {
                await this.getNewTitles({ showNonEntitled: true })
            } catch(error) {
                this._application.log('Ipc:xCloud', 'Unable to preload new titles for library sort:', error)
            }
        }
        if(filter?.sort === 'recent' && this._recentTitles.length === 0){
            try {
                await this.getRecentTitles()
            } catch(error) {
                this._application.log('Ipc:xCloud', 'Unable to preload recent titles for library sort:', error)
            }
        }
        if(filter?.input === 'kbm' && this._mkbProducts.size === 0){
            try {
                await this.loadMouseKeyboardProducts()
            } catch(error) {
                this._application.log('Ipc:xCloud', 'Unable to preload mouse & keyboard list for library filter:', error)
            }
        }
        return {
            recentlyAddedIds: this._newTitles,
            recentIds: this._recentTitles,
            mkbProducts: this._mkbProducts,
        }
    }

    async filterTitles(filter: { name?: string; onlyEntitled?: boolean; category?: string; ownership?: OwnershipFilter; generation?: CatalogGeneration; sort?: CatalogSort; letter?: CatalogLetter; input?: CatalogInputFilter; players?: CatalogPlayerMode[]; features?: CatalogFeature[] }){
        if(!this._titlesAreLoaded){
            await this.loadTitles()
        }

        const extra = await this.resolveLibraryExtras(filter)
        return this._titleManager.filterTitles(filter || {}, extra)
    }

    async queryLibrary(filter: { name?: string; onlyEntitled?: boolean; category?: string; ownership?: OwnershipFilter; generation?: CatalogGeneration; sort?: CatalogSort; letter?: CatalogLetter; input?: CatalogInputFilter; players?: CatalogPlayerMode[]; features?: CatalogFeature[] }){
        if(!this._titlesAreLoaded){
            await this.loadTitles()
        }

        const extra = await this.resolveLibraryExtras(filter)
        return this._titleManager.queryLibrary(filter || {}, extra)
    }

    async getCategories(args: { ownership?: OwnershipFilter; generation?: CatalogGeneration; onlyEntitled?: boolean; input?: CatalogInputFilter; players?: CatalogPlayerMode[]; features?: CatalogFeature[] } = {}){
        if(!this._titlesAreLoaded){
            await this.loadTitles()
        }

        const extra = await this.resolveLibraryExtras(args)
        return this._titleManager.getCategories(args || {}, extra)
    }

    async getOptimizedTitles(){
        if(!this._titlesAreLoaded){
            await this.loadTitles()
        }

        return this._titleManager.getOptimizedTitles()
    }

    async getNewTitles(args:TitleListArgs = {}){
        if(!this._titlesAreLoaded){
            await this.loadTitles()
        }

        if(this._newTitlesLastUpdate < Date.now() - 3600*1000){
            const titles:any = await this._titleManager.getNewTitles()
            const returnTitles = []

            for(const title of Object.values(titles) as any[]){
                if(title.id !== undefined){
                    const storeTitle = this._titleManager.findTitleByProductId(title.id)

                    if(storeTitle === undefined){
                        this._application.log('Ipc:xCloud', 'Title not found in cache:', storeTitle, title)
                    } else {
                        returnTitles.push(storeTitle.titleId)
                    }
                } else {
                    this._application.log('Ipc:xCloud', 'Title found without an id:', title)
                }
            }

            this._newTitles = returnTitles
            this._newTitlesLastUpdate = Date.now()
        }

        return this.filterTitlesByEntitlement(this._newTitles, args?.showNonEntitled)
    }

    // Product ids of the games that support a mouse and keyboard natively. The list rarely changes: kept for 6 hours.
    async loadMouseKeyboardProducts(): Promise<Set<string>> {
        if(this._mkbProductsLastUpdate > Date.now() - 6*3600*1000){
            return this._mkbProducts
        }
        const list:any = await this._titleManager.getMouseKeyboardTitles()
        const products = new Set<string>()
        for(const entry of Object.values(list || {}) as any[]){
            const normalized = normalizeProductId(entry?.id)
            if(normalized){
                products.add(normalized)
            }
        }
        this._mkbProducts = products
        this._mkbProductsLastUpdate = Date.now()
        return products
    }

    // Cloud play time counted on this device (see shared/cloudUsage.ts).
    async getCloudUsage(){
        const now = Date.now()
        const ledger = normalizeLedger(this._application._store.get(CLOUD_USAGE_STORE_KEY))
        const timeLeft = normalizeReading(this._application._store.get(CLOUD_TIME_LEFT_STORE_KEY))
        return { usedSeconds: usedSecondsThisMonth(ledger, now), month: monthKey(now), timeLeft }
    }

    // Xbox tells a running cloud game how much time the account has left.
    async setCloudTimeLeft(args: { seconds?: unknown } = {}){
        const reading = normalizeReading({ seconds: args?.seconds, at: Date.now() })
        if(reading){
            this._application._store.set(CLOUD_TIME_LEFT_STORE_KEY, reading)
        }
        return reading !== undefined
    }

    // Measures the regions of the account. A second request while it runs gets the same result.
    async testRegions(){
        if(this._regionTestAbort?.signal.aborted){
            this._regionTest = undefined
            this._regionTestAbort = undefined
        }
        if(!this._regionTest){
            const controller = new AbortController()
            this._regionTestAbort = controller
            const runPromise = testRegions(this._application._cloudRegions, undefined, controller.signal).finally(() => {
                if(this._regionTestAbort === controller){
                    this._regionTestAbort = undefined
                }
                if(this._regionTest === runPromise){
                    this._regionTest = undefined
                }
            })
            this._regionTest = runPromise
        }
        return { regions: await this._regionTest }
    }

    cancelTestRegions(){
        this._regionTestAbort?.abort()
        this._regionTestAbort = undefined
        this._regionTest = undefined
        return Promise.resolve(true)
    }

    // A running cloud stream reports the play time since its last report. Reports from the future are clipped.
    async addCloudPlaytime(args: { startedAt?: unknown; endedAt?: unknown } = {}){
        const endedAt = Math.min(Number(args?.endedAt), Date.now() + 5000)
        // The renderer reports at most two ticks at a time; anything longer is clipped.
        const startedAt = Math.max(Number(args?.startedAt), endedAt - CLOUD_USAGE_TICK_MS * 2)
        const ledger = addPlaySpan(this._application._store.get(CLOUD_USAGE_STORE_KEY), startedAt, endedAt)
        this._application._store.set(CLOUD_USAGE_STORE_KEY, ledger)
        const timeLeft = deductPlayed(this._application._store.get(CLOUD_TIME_LEFT_STORE_KEY), startedAt, endedAt)
        if(timeLeft){
            this._application._store.set(CLOUD_TIME_LEFT_STORE_KEY, timeLeft)
        }
        return { usedSeconds: usedSecondsThisMonth(ledger, Date.now()) }
    }

    // Whether a cloud game supports a mouse and keyboard natively. Any failure answers false: it only drives a hint.
    async supportsMouseKeyboard(args:getTitleArgs){
        if(typeof args?.titleId !== 'string' || args.titleId === ''){
            return false
        }
        try {
            if(!this._titlesAreLoaded){
                await this.loadTitles()
            }
            const products = await this.loadMouseKeyboardProducts()
            const title = this._titleManager.findTitle(args.titleId)
            return hasNormalizedProductId(products, args.titleId) || hasNormalizedProductId(products, title?.productId)
        } catch(error) {
            this._application.log('Ipc:xCloud', 'Could not load the mouse and keyboard titles:', error)
            return false
        }
    }

    async getTitle(args:getTitleArgs){
        if(!this._titlesAreLoaded){
            await this.loadTitles()
        }

        const title = this._titleManager.findTitle(args.titleId)
        return title ? {
            ...title,
            catalogPending: this._titleManager._catalogIsRefreshing && !title.catalogDetails,
        } : undefined
    }

    destroy(): void {
        this._isDestroyed = true
        this._regionTestAbort?.abort()
        this._regionTestAbort = undefined
        const entries = Array.from(this._waitEntries)
        this._waitEntries.clear()
        for(const entry of entries){
            clearTimeout(entry.timeoutId)
            entry.resolveCallback(undefined)
        }
    }
}
