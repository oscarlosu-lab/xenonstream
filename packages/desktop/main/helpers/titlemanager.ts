import Application from '../application'
import HTTP from './http'
import Store from 'electron-store'
import path from 'node:path'
import { selectOptimizedTitles } from '../../shared/homeRows'
import { consoleGeneration, isFreeToPlay, isInGamePass } from '../../shared/titleBadges'
import {
    buildCategoryCounts,
    buildLetterCounts,
    buildLetterGroups,
    CatalogFeature,
    CatalogInputFilter,
    CatalogLetter,
    CatalogPlayerMode,
    CatalogTitleLike,
    CategoryCount,
    extractAddedDate,
    extractCatalogAttributes,
    filterCatalogTitles,
    LetterCount,
    LetterGroup,
    normalizeCategories,
    CatalogGeneration,
    CatalogSort,
    normalizeCatalogGeneration,
    normalizeCatalogInput,
    normalizeCatalogLetter,
    normalizeCatalogSort,
    normalizeFeatures,
    normalizeOwnershipFilter,
    normalizePlayerModes,
    OwnershipFilter,
} from '../../shared/catalogFilters'

const CATALOG_BATCH_SIZE = 100
const CATALOG_CONCURRENCY = 3
const CATALOG_COLLATOR = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

export function normalizeProductId(productId: unknown): string | undefined {
    if (typeof productId !== 'string') {
        return undefined
    }
    const trimmed = productId.trim()
    return trimmed !== '' ? trimmed.toUpperCase() : undefined
}

export function hasNormalizedProductId(set: ReadonlySet<string> | undefined, id: unknown): boolean {
    if (!set || typeof id !== 'string') {
        return false
    }
    const trimmed = id.trim()
    if (trimmed === '') {
        return false
    }
    return set.has(trimmed) || set.has(trimmed.toUpperCase()) || set.has(trimmed.toLowerCase())
}

export function compareTitleNames(a: string, b: string): number {
    return CATALOG_COLLATOR.compare(a, b)
}

export function extractProductDetails(raw: any): titleInfoArgs | undefined {
    if (!raw || typeof raw !== 'object') {
        return undefined
    }
    if (raw.product && typeof raw.product === 'object' && (raw.product.XCloudTitleId || raw.product.StoreId || raw.product.ProductTitle)) {
        return raw.product as titleInfoArgs
    }
    if (raw.productInfo && typeof raw.productInfo === 'object' && (raw.productInfo.XCloudTitleId || raw.productInfo.StoreId || raw.productInfo.ProductTitle)) {
        return raw.productInfo as titleInfoArgs
    }
    if (raw.XCloudTitleId || raw.StoreId || raw.ProductTitle) {
        return raw as titleInfoArgs
    }
    return undefined
}

interface titleInfoArgs {
    ProductTitle: string;
    PublisherName: string;
    XCloudTitleId: string;
    Image_Tile: any;
    Image_Poster: any;
    Streamability: any;
    Categories: any;
    LocalizedCategories: any;
    XCloudOfferings: any;
    XboxTitleId: string;
    ChildXboxTitleIds: any;
    StoreId: string;
}


interface FilterArgs {
    name?: string;
    onlyEntitled?: boolean;
    showNonEntitled?: boolean;
    category?: string;
    ownership?: OwnershipFilter;
    sort?: CatalogSort;
    generation?: CatalogGeneration;
    letter?: CatalogLetter;
    input?: CatalogInputFilter;
    players?: readonly CatalogPlayerMode[];
    features?: readonly CatalogFeature[];
}

interface CategoryArgs {
    ownership?: OwnershipFilter;
    generation?: CatalogGeneration;
    onlyEntitled?: boolean;
    input?: CatalogInputFilter;
    players?: readonly CatalogPlayerMode[];
    features?: readonly CatalogFeature[];
}

export interface CatalogExtraSignals {
    recentlyAddedIds?: readonly string[];
    recentIds?: readonly string[];
    mkbProducts?: ReadonlySet<string>;
}

export interface LibraryQueryResult {
    titleIds: string[];
    total: number;
    letters: LetterCount[];
    letterGroups: LetterGroup[];
    catalogRefreshing: boolean;
}

function resolveOwnership(filter: { ownership?: unknown; onlyEntitled?: boolean }): OwnershipFilter {
    if (filter.ownership !== undefined) {
        return normalizeOwnershipFilter(filter.ownership)
    }
    return filter.onlyEntitled === false ? 'all' : 'playable'
}

export default class TitleManager {

    _application:Application
    _store:Store
    _http:HTTP

    _xCloudTitles = {}
    _titlesByProductId = new Map<string, Title>()
    _productIdQueue:string[] = []
    _catalogRefresh:Promise<void> = Promise.resolve()
    _catalogGeneration = 0
    _catalogIsRefreshing = false

    _xCloudRecentTitles = {}
    _xCloudRecentTitlesLastUpdate = 0

    constructor(application){
        this._application = application
        // Keep the ~30 MB catalog cache out of config.json so main-process settings reads stay fast
        const mainStore = application?._store
        const cwd = typeof mainStore?.path === 'string' && mainStore.path.length > 0
            ? path.dirname(mainStore.path)
            : undefined
        this._store = new Store(cwd ? { name: 'catalog-cache', cwd } : { name: 'catalog-cache' })
        this._http = new HTTP(this._application)

        if (mainStore && mainStore !== this._store) {
            try {
                const legacyCache = mainStore.get?.('xcloud_catalog_cache')
                if (legacyCache && typeof legacyCache === 'object' && Object.keys(legacyCache).length > 0) {
                    const currentCache = this._store.get('xcloud_catalog_cache', {}) as Record<string, titleInfoArgs>
                    if (!currentCache || Object.keys(currentCache).length === 0) {
                        this._store.set('xcloud_catalog_cache', legacyCache)
                    }
                    mainStore.delete?.('xcloud_catalog_cache')
                } else if (legacyCache !== undefined) {
                    mainStore.delete?.('xcloud_catalog_cache')
                }
            } catch (error) {
                this._application?.log?.('TitleManager', 'Unable to migrate legacy title cache:', error)
            }
        }
    }

    setCloudTitles(titles){
        this._xCloudTitles = {}
        this._titlesByProductId = new Map<string, Title>()
        const generation = ++this._catalogGeneration
        this._catalogIsRefreshing = false

        const entitledProductIds:string[] = []
        const otherProductIds:string[] = []
        for(const rawTitle of Object.values(titles.results || {}) as TitleDetails[]){
            if(!rawTitle?.titleId){
                this._application.log('TitleManager', 'Ignoring title without a title ID:', rawTitle)
                continue
            }

            const titleItem = new Title(rawTitle)
            this._xCloudTitles[rawTitle.titleId] = titleItem

            const normalizedProductId = normalizeProductId(titleItem.productId)
            if(normalizedProductId){
                if(!this._titlesByProductId.has(normalizedProductId)){
                    this._titlesByProductId.set(normalizedProductId, titleItem)
                }
                if(titleItem.hasEntitlement){
                    entitledProductIds.push(titleItem.productId)
                } else {
                    otherProductIds.push(titleItem.productId)
                }
            }
        }

        // Enrich every title, prioritising playable titles for the default view.
        const seenNormalized = new Set<string>()
        const queued:string[] = []
        for(const productId of [...entitledProductIds, ...otherProductIds]){
            const normalized = normalizeProductId(productId)
            if(!normalized || seenNormalized.has(normalized)){
                continue
            }
            seenNormalized.add(normalized)
            queued.push(productId)
        }
        this._productIdQueue = queued

        let cachedCatalog:Record<string, titleInfoArgs> = {}
        try {
            cachedCatalog = this._store.get('xcloud_catalog_cache', {}) as Record<string, titleInfoArgs> || {}
            this.populateTitleInfo(cachedCatalog)
        } catch(error) {
            this._application.log('TitleManager', 'Unable to read title cache:', error)
        }

        if(this._productIdQueue.length === 0){
            this._catalogRefresh = Promise.resolve()
            return this._catalogRefresh
        }

        const uncachedProductIds = this._productIdQueue.filter((productId) => {
            return this.findTitleByProductId(productId)?.catalogDetails === undefined
        })
        const cachedProductIds = this._productIdQueue.filter((productId) => {
            return this.findTitleByProductId(productId)?.catalogDetails !== undefined
        })

        this._catalogIsRefreshing = true
        this._catalogRefresh = this.refreshCatalog([
            ...uncachedProductIds,
            ...cachedProductIds,
        ], cachedCatalog, generation).catch((error) => {
            this._application.log('TitleManager', 'Unable to refresh title cache:', error)
        }).finally(() => {
            if(generation === this._catalogGeneration){
                this._catalogIsRefreshing = false
            }
        })

        return this._catalogRefresh
    }

    waitForCatalog(){
        return this._catalogRefresh
    }

    async refreshCatalog(productIds:string[], cachedCatalog:Record<string, titleInfoArgs>, generation = this._catalogGeneration){
        const batches:string[][] = []
        for(let i = 0; i < productIds.length; i += CATALOG_BATCH_SIZE) {
            batches.push(productIds.slice(i, i + CATALOG_BATCH_SIZE))
        }

        const allProducts:Record<string, titleInfoArgs> = {}
        let nextBatch = 0

        const processNextBatch = async ():Promise<void> => {
            if(generation !== this._catalogGeneration){
                return
            }
            const batch = batches[nextBatch++]
            if(batch === undefined){
                return
            }

            await this.processCatalogBatch(batch, allProducts, generation)
            return processNextBatch()
        }

        const workers = Array.from({ length: Math.min(CATALOG_CONCURRENCY, batches.length) }, processNextBatch)

        await Promise.all(workers)

        if(generation !== this._catalogGeneration){
            return
        }

        const currentProductIds = new Set(
            productIds
                .map((id) => normalizeProductId(id))
                .filter((id): id is string => Boolean(id)),
        )
        const productsToCache: Record<string, titleInfoArgs> = {}
        const keyByNormalizedStoreId = new Map<string, string>()
        const assignCacheEntry = (key: string, product: titleInfoArgs) => {
            const storeId = normalizeProductId(product?.StoreId)
            if (!storeId || !currentProductIds.has(storeId)) {
                return
            }
            const existingKey = keyByNormalizedStoreId.get(storeId)
            if (existingKey !== undefined && existingKey !== key) {
                delete productsToCache[existingKey]
            }
            keyByNormalizedStoreId.set(storeId, key)
            productsToCache[key] = product
        }
        for (const [key, product] of Object.entries(cachedCatalog || {})) {
            assignCacheEntry(key, product)
        }
        for (const [key, product] of Object.entries(allProducts)) {
            assignCacheEntry(key, product)
        }

        this._store.set('xcloud_catalog_cache', productsToCache)
    }

    async processCatalogBatch(batch:string[], allProducts:Record<string, titleInfoArgs>, generation = this._catalogGeneration):Promise<void>{
        try {
            const normalizedBatch = batch.map((id) => normalizeProductId(id) ?? id)
            const result:any = await this._http.post('catalog.gamepass.com', '/v3/products?market=US&language=en-US&hydration=RemoteHighSapphire0', {
                'Products': normalizedBatch,
            }, {
                'ms-cv': 0,
                'calling-app-name': 'Xbox Cloud Gaming Web',
                'calling-app-version': '21.0.0',
            })

            if(generation !== this._catalogGeneration){
                return
            }

            if(result?.Products && typeof result.Products === 'object'){
                Object.assign(allProducts, result.Products)
                this.populateTitleInfo(result.Products)
            } else {
                this._application.log('TitleManager', 'Catalog batch returned no products:', batch)
            }
        } catch(error) {
            this._application.log('TitleManager', 'Unable to resolve catalog batch:', error)
        }
    }

    getNewTitles(){
        return this._http.get('catalog.gamepass.com', '/sigls/v2?id=f13cf6b4-57e6-4459-89df-6aec18cf0538&market=US&language=en-US')
    }

    // Store list of the cloud games that support a mouse and keyboard natively
    getMouseKeyboardTitles(){
        return this._http.get('catalog.gamepass.com', '/sigls/v2?id=3aa7a358-f15b-476b-af7e-134a250c08a0&market=US&language=en-US')
    }

    populateTitleInfo(titleInfo:Record<string, titleInfoArgs> | titleInfoArgs[]){
        for(const entry of Object.values(titleInfo)){
            const product = extractProductDetails(entry)
            if(!product){
                continue
            }

            const xCloudTitle = product.XCloudTitleId

            if(this._xCloudTitles[xCloudTitle] !== undefined){
                this._xCloudTitles[xCloudTitle].setCatalogDetails(product)

            } else {
                const altTitle = this.findTitleByProductId(product.StoreId)
                if(altTitle !== undefined){
                    altTitle.setCatalogDetails(product)

                } else {
                    this._application.log('TitleManager', 'Title not found in cache:', product.XCloudTitleId, product.StoreId, product)
                }
            }
        }
    }

    findTitleByProductId(productId:string){
        const normalized = normalizeProductId(productId)
        if(!normalized){
            return undefined
        }
        const indexed = this._titlesByProductId.get(normalized)
        if(indexed !== undefined){
            return indexed
        }
        for(const title in this._xCloudTitles){
            if(normalizeProductId(this._xCloudTitles[title].productId) === normalized){
                return this._xCloudTitles[title]
            }
        }

        return undefined
    }

    findTitle(titleId:string){
        if(this._xCloudTitles[titleId] !== undefined){
            return this._xCloudTitles[titleId]
        }

        return undefined
    }

    getTitles(onlyEntitled = true){
        const returnTitles = []

        for(const title in this._xCloudTitles){
            const titleObj = this._xCloudTitles[title]

            if(!onlyEntitled || titleObj.hasEntitlement === true){
                returnTitles.push(titleObj.titleId)
            }
        }

        return returnTitles
    }

    toCatalogEntries(extra?:CatalogExtraSignals):CatalogTitleLike[]{
        const recentlyAddedRank = new Map<string, number>()
        if(Array.isArray(extra?.recentlyAddedIds)){
            extra.recentlyAddedIds.forEach((id, idx) => {
                if(typeof id === 'string' && !recentlyAddedRank.has(id)){
                    recentlyAddedRank.set(id, idx)
                }
            })
        }
        const recentRank = new Map<string, number>()
        if(Array.isArray(extra?.recentIds)){
            extra.recentIds.forEach((id, idx) => {
                if(typeof id === 'string' && !recentRank.has(id)){
                    recentRank.set(id, idx)
                }
            })
        }
        const mkbProducts = extra?.mkbProducts

        return Object.values(this._xCloudTitles as Record<string, Title>).map((titleObj) => {
            const attributes = extractCatalogAttributes(titleObj.catalogDetails)
            const supportsKbm = attributes.includes('ConsoleKeyboardMouse')
                || hasNormalizedProductId(mkbProducts, titleObj.titleId)
                || hasNormalizedProductId(mkbProducts, titleObj.productId)
            const supportsController = Array.isArray(titleObj.supportedInputTypes) && titleObj.supportedInputTypes.length > 0
                ? titleObj.supportedInputTypes.some((value: unknown) => typeof value === 'string' && value.toLowerCase().includes('controller'))
                : true
            return {
                titleId: titleObj.titleId,
                hasEntitlement: titleObj.hasEntitlement === true,
                categories: titleObj.categories,
                name: titleObj.catalogDetails?.ProductTitle,
                inGamePass: isInGamePass(titleObj),
                isFreeInStore: isFreeToPlay(titleObj),
                generation: consoleGeneration(titleObj),
                releaseDate: titleObj.catalogDetails?.OriginalReleaseDate,
                addedDate: extractAddedDate(titleObj.catalogDetails),
                recentlyAddedRank: recentlyAddedRank.get(titleObj.titleId),
                recentRank: recentRank.get(titleObj.titleId),
                attributes,
                supportsKbm,
                supportsController,
            }
        })
    }

    /** Playable titles optimized for Xbox Series X|S, newest first (Home row). */
    getOptimizedTitles(limit?:number){
        return selectOptimizedTitles(Object.values(this._xCloudTitles as Record<string, Title>).map((titleObj) => ({
            titleId: titleObj.titleId,
            hasEntitlement: titleObj.hasEntitlement === true,
            catalogDetails: titleObj.catalogDetails,
            releaseDate: titleObj.catalogDetails?.OriginalReleaseDate,
        })), limit)
    }

    filterTitles(filter:FilterArgs, extra?:CatalogExtraSignals){
        return filterCatalogTitles(this.toCatalogEntries(extra), {
            category: typeof filter?.category === 'string' ? filter.category : undefined,
            ownership: resolveOwnership(filter || {}),
            query: typeof filter?.name === 'string' ? filter.name : '',
            sort: normalizeCatalogSort(filter?.sort),
            generation: normalizeCatalogGeneration(filter?.generation),
            letter: normalizeCatalogLetter(filter?.letter),
            input: normalizeCatalogInput(filter?.input),
            players: normalizePlayerModes(filter?.players),
            features: normalizeFeatures(filter?.features),
        }).map((entry) => entry.titleId)
    }

    queryLibrary(filter:FilterArgs = {}, extra?:CatalogExtraSignals):LibraryQueryResult{
        const sort = normalizeCatalogSort(filter?.sort)
        const letter = normalizeCatalogLetter(filter?.letter)
        const withoutLetter = filterCatalogTitles(this.toCatalogEntries(extra), {
            category: typeof filter?.category === 'string' ? filter.category : undefined,
            ownership: resolveOwnership(filter || {}),
            query: typeof filter?.name === 'string' ? filter.name : '',
            sort: 'default',
            generation: normalizeCatalogGeneration(filter?.generation),
            input: normalizeCatalogInput(filter?.input),
            players: normalizePlayerModes(filter?.players),
            features: normalizeFeatures(filter?.features),
        })
        const letters = buildLetterCounts(withoutLetter)
        const sorted = filterCatalogTitles(withoutLetter, {
            ownership: 'all',
            letter,
            sort,
        })
        const letterGroups = (sort === 'name' || sort === 'name_desc') && letter === ''
            ? buildLetterGroups(sorted)
            : []
        return {
            titleIds: sorted.map((entry) => entry.titleId),
            total: sorted.length,
            letters,
            letterGroups,
            catalogRefreshing: this._catalogIsRefreshing,
        }
    }

    getCategories(args:CategoryArgs = {}, extra?:CatalogExtraSignals):CategoryCount[]{
        const entries = filterCatalogTitles(this.toCatalogEntries(extra), {
            ownership: resolveOwnership(args || {}),
            generation: normalizeCatalogGeneration(args?.generation),
            input: normalizeCatalogInput(args?.input),
            players: normalizePlayerModes(args?.players),
            features: normalizeFeatures(args?.features),
        })
        return buildCategoryCounts(entries)
    }
}

interface TitleDetails {
    titleId:string;
    details?: {
        productId:string;
        xboxTitleId:number;
        hasEntitlement:boolean;
        supportsInAppPurchases:boolean;
        supportedTabs: any;
        supportedInputTypes: any;
        programs: any;
        userPrograms: any;
        userSubscriptions: any;
        isFreeInStore: boolean;
        maxGameplayTimeInSeconds: number;
    };
}

export class Title {

    titleId: string
    productId?: string
    xboxTitleId?: number
    supportedInputTypes: any
    catalogDetails: any
    categories: string[] = []
    hasEntitlement: boolean
    /** Free-to-play in the Store. `hasEntitlement` already includes these, so keep the flag to tell them apart. */
    isFreeInStore: boolean

    constructor(title:TitleDetails){
        this.titleId = title.titleId
        this.productId = title.details?.productId
        this.xboxTitleId = title.details?.xboxTitleId
        this.supportedInputTypes = title.details?.supportedInputTypes
        this.hasEntitlement = Boolean(title.details?.hasEntitlement || title.details?.isFreeInStore)
        this.isFreeInStore = Boolean(title.details?.isFreeInStore)
    }

    setCatalogDetails(titleInfo:titleInfoArgs){
        this.catalogDetails = titleInfo
        this.categories = normalizeCategories(titleInfo?.Categories)
    }

    toString(){
        return JSON.stringify(this)
    }

    restoreFromCache(cachedObj){
        this.catalogDetails = cachedObj.catalogDetails
        this.categories = normalizeCategories(cachedObj.catalogDetails?.Categories)
    }
}
