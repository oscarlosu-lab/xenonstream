import React from 'react'
import Head from 'next/head'
import Ipc from '../../lib/ipc'
import Link from 'next/link'
import Loader from '../../components/ui/loader'
import ScrollGrid, { ScrollGridGroupHeader } from '../../components/ui/scrollgrid'
import GameTitleDynamic from '../../components/ui/game/titledynamic'
import BreadcrumbBar from '../../components/ui/breadcrumbbar'
import Button from '../../components/ui/button'
import CatalogFilterBar from '../../components/xcloud/catalogFilterBar'
import LetterRadialMenu from '../../components/xcloud/letterRadialMenu'
import LibraryButtonsTip from '../../components/xcloud/libraryButtonsTip'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import {
    activeAdvancedFilterCount,
    CatalogFeature,
    CatalogGeneration,
    CatalogInputFilter,
    CatalogLetter,
    CatalogPlayerMode,
    CatalogSort,
    catalogGridKey,
    CategoryCount,
    LetterCount,
    LetterGroup,
    OwnershipFilter,
} from '../../../shared/catalogFilters'

interface LibraryQueryPayload {
    titleIds: string[]
    total: number
    letters: LetterCount[]
    letterGroups: LetterGroup[]
    catalogRefreshing: boolean
}
import { SEARCH_FILLED_EVENT } from '../../../shared/buttonHints'
import { useCatalogSessionState } from '../../lib/catalog-session'
import { requestOnScreenKeyboard } from '../../components/ui/osk/host'
import {
    GAMEPAD_FOCUS_REQUEST_EVENT,
    GAMEPAD_LETTER_WHEEL_COMMIT_EVENT,
    GAMEPAD_LETTER_WHEEL_OPEN_EVENT,
    scrollAppBodyToTop,
} from '../../lib/use-gamepad-navigation'

const SEARCH_DEBOUNCE_MS = 150

function xCloudLibrary() {
    const { t } = useTranslation()
    const [filters, updateFilters] = useCatalogSessionState()
    const [searchTerm, setSearchTerm] = React.useState(filters.query)
    const [letterWheelOpen, setLetterWheelOpen] = React.useState(false)
    const [letterWheelOpenedByHold, setLetterWheelOpenedByHold] = React.useState(false)
    const searchRef = React.useRef<HTMLInputElement>(null)
    const focusFirstTitleRef = React.useRef(false)

    React.useEffect(() => {
        const onOpenWheel = () => {
            setLetterWheelOpenedByHold(true)
            setLetterWheelOpen(true)
        }
        window.addEventListener(GAMEPAD_LETTER_WHEEL_OPEN_EVENT, onOpenWheel)
        return () => window.removeEventListener(GAMEPAD_LETTER_WHEEL_OPEN_EVENT, onOpenWheel)
    }, [])

    React.useEffect(() => {
        const handler = setTimeout(() => {
            if (searchTerm !== filters.query) {
                updateFilters({ query: searchTerm })
            }
        }, SEARCH_DEBOUNCE_MS)
        return () => {
            clearTimeout(handler)
        }
    }, [searchTerm, filters.query, updateFilters])

    const searchFilled = searchTerm !== ''
    React.useEffect(() => {
        window.dispatchEvent(new CustomEvent(SEARCH_FILLED_EVENT, { detail: searchFilled }))
    }, [searchFilled])

    const trimmedSearch = filters.query.trim()
    const advancedCount = activeAdvancedFilterCount(filters)
    const filterActive = trimmedSearch !== '' || filters.category !== '' || filters.letter !== '' || advancedCount > 0

    const libraryQuery = useQuery<LibraryQueryPayload>(
        ['xCloudLibrary', trimmedSearch, filters.category, filters.ownership, filters.generation, filters.sort, filters.letter, filters.input, filters.players.join(','), filters.features.join(',')],
        () => Ipc.send('xCloud', 'queryLibrary', {
            name: trimmedSearch,
            category: filters.category,
            ownership: filters.ownership,
            generation: filters.generation,
            sort: filters.sort,
            letter: filters.letter,
            input: filters.input,
            players: filters.players,
            features: filters.features,
        }),
        // Names, categories, attributes and dates arrive in the background after the title list
        {
            staleTime: 60 * 1000,
            keepPreviousData: true,
            refetchInterval: (data) => (data?.catalogRefreshing && (filterActive || filters.sort !== 'default')) ? 2000 : false,
        },
    )

    const categoriesQuery = useQuery<CategoryCount[]>(
        ['xCloudCategories', filters.ownership, filters.generation, filters.input, filters.players.join(','), filters.features.join(',')],
        () => Ipc.send('xCloud', 'getCategories', {
            ownership: filters.ownership,
            generation: filters.generation,
            input: filters.input,
            players: filters.players,
            features: filters.features,
        }),
        { staleTime: 60 * 1000, keepPreviousData: true, refetchInterval: (data) => (data && data.length > 0) ? 30 * 1000 : 3000 },
    )

    const titles: string[] = libraryQuery.data?.titleIds || []
    const totalCount: number = libraryQuery.data?.total ?? titles.length
    const letters: LetterCount[] = React.useMemo(() => libraryQuery.data?.letters || [], [libraryQuery.data?.letters])
    const groupHeaders = React.useMemo(() => {
        const groups = libraryQuery.data?.letterGroups
        if (!Array.isArray(groups) || groups.length === 0) return undefined
        const map = new Map<number, ScrollGridGroupHeader>()
        for (const group of groups) {
            map.set(group.startIndex, { letter: group.letter, count: group.count })
        }
        return map
    }, [libraryQuery.data?.letterGroups])
    const categories: CategoryCount[] = React.useMemo(() => categoriesQuery.data || [], [categoriesQuery.data])
    const categoryNames = React.useMemo(() => categories.map((entry) => entry.name), [categories])

    // A category that no longer has titles (e.g. after switching the ownership toggle) falls back to "All".
    React.useEffect(() => {
        if (filters.category !== '' && categoryNames.length > 0 && !categoryNames.includes(filters.category)) {
            updateFilters({ category: '' })
        }
    }, [categoryNames, filters.category, updateFilters])

    // A letter that no longer has titles (e.g. after narrowing filters) falls back to "All".
    React.useEffect(() => {
        if (filters.letter === '' || letters.length === 0) return
        if (!letters.some((entry) => entry.count > 0)) return
        const match = letters.find((entry) => entry.letter === filters.letter)
        if (!match || match.count === 0) {
            updateFilters({ letter: '' })
        }
    }, [letters, filters.letter, updateFilters])

    // LB / RB switch the category tab (buttons in the filter bar); focus then returns to the first title.
    // LT / RT jump one screen inside the grid (ScrollGrid).
    const stepCategory = React.useCallback((category: string) => {
        focusFirstTitleRef.current = true
        updateFilters({ category })
        scrollAppBodyToTop()
    }, [updateFilters])

    const handleWheelSelect = React.useCallback((letter: CatalogLetter) => {
        window.dispatchEvent(new CustomEvent(GAMEPAD_LETTER_WHEEL_COMMIT_EVENT))
        setLetterWheelOpen(false)
        setLetterWheelOpenedByHold(false)
        focusFirstTitleRef.current = true
        updateFilters({ letter })
        scrollAppBodyToTop()
    }, [updateFilters])

    React.useEffect(() => {
        if (!focusFirstTitleRef.current || libraryQuery.isFetching) {
            return
        }
        let frames = 0
        let raf = 0
        const tryFocus = () => {
            const first = document.querySelector<HTMLElement>('#app_body_container [data-gamepad-tile][data-gamepad-initial-focus]')
                ?? (frames >= 60 ? document.querySelector<HTMLElement>('#app_body_container [data-gamepad-tile]') : null)
            if (first) {
                focusFirstTitleRef.current = false
                scrollAppBodyToTop()
                window.dispatchEvent(new CustomEvent(GAMEPAD_FOCUS_REQUEST_EVENT, { detail: { element: first } }))
                return
            }
            if (++frames < 90 && titles.length > 0) {
                raf = window.requestAnimationFrame(tryFocus)
            } else {
                focusFirstTitleRef.current = false
            }
        }
        raf = window.requestAnimationFrame(tryFocus)
        return () => window.cancelAnimationFrame(raf)
    }, [titles, libraryQuery.isFetching])

    // Y focuses the search box: open the on-screen keyboard chosen in Settings > Input.
    React.useEffect(() => {
        const input = searchRef.current
        if (!input) {
            return
        }
        const onGamepadFocus = () => requestOnScreenKeyboard(input)
        input.addEventListener('xenonstream:gamepad-search-focus', onGamepadFocus)
        return () => input.removeEventListener('xenonstream:gamepad-search-focus', onGamepadFocus)
    }, [])

    const clearFilters = React.useCallback(() => {
        setSearchTerm('')
        updateFilters({
            query: '',
            category: '',
            generation: 'any',
            letter: '',
            input: 'any',
            players: [],
            features: [],
        })
    }, [updateFilters])

    const clearAdvancedFilters = React.useCallback(() => {
        updateFilters({
            generation: 'any',
            input: 'any',
            players: [],
            features: [],
        })
    }, [updateFilters])

    const renderContent = () => {
        if (libraryQuery.isLoading && !libraryQuery.data) {
            return <Loader />
        }

        if (titles.length === 0) {
            return (
                <div style={{ textAlign: 'center', padding: '60px 20px', color: '#888888', fontSize: '16px' }}>
                    <p style={{ marginBottom: '12px' }}>{ filterActive ? t('catalog.noGamesMatch') : t('page.xCloudLibrary.noGamesFound') }</p>
                    { filterActive ? (
                        <Button className="btn-small btn-primary" label={ t('catalog.clearFilters') } onClick={ clearFilters } />
                    ) : null }
                </div>
            )
        }

        return (
            <ScrollGrid
                key={ catalogGridKey({
                    query: trimmedSearch,
                    category: filters.category,
                    ownership: filters.ownership,
                    generation: filters.generation,
                    sort: filters.sort,
                    letter: filters.letter,
                    input: filters.input,
                    players: filters.players,
                    features: filters.features,
                }) }
                gamepadJump={ true }
                groupHeaders={ groupHeaders }
                onGroupSelect={ (selected) => {
                    updateFilters({ letter: selected as CatalogLetter })
                    scrollAppBodyToTop()
                } }
            >
                { titles.map((item, index) => (
                    <GameTitleDynamic
                        titleId={ item }
                        key={ item }
                        initialFocus={ index === 0 }
                    />
                )) }
            </ScrollGrid>
        )
    }

    return (
        <div data-gamepad-letter-wheel-host="">
            <Head>
                <title>XenonStream - {t('page.xCloudLibrary.pageTitle')}</title>
            </Head>

            <BreadcrumbBar>
                <Link href="/xcloud/home">{t('page.xCloudLibrary.breadcrumb1')}</Link>
                <Link href="/xcloud/library">{t('page.xCloudLibrary.breadcrumb2')}</Link>
            </BreadcrumbBar>

            <h2 className="title" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                <span>{t('page.xCloudLibrary.title')}</span>

                <input
                    ref={ searchRef }
                    type="text"
                    inputMode="search"
                    enterKeyHint="search"
                    className="text h2-search"
                    style={{ float: 'none', margin: 0, marginInlineEnd: '20px' }}
                    placeholder={t('page.xCloudLibrary.searchPlaceholder')}
                    aria-label={t('page.xCloudLibrary.searchPlaceholder')}
                    data-gamepad-search=""
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    onKeyDown={(e) => {
                        // Typing in the search box must not reach global shortcuts.
                        if (e.key !== 'Escape') {
                            e.stopPropagation()
                        }
                    }}
                />
            </h2>

            <LibraryButtonsTip />

            <CatalogFilterBar
                categories={ categories }
                category={ filters.category }
                ownership={ filters.ownership }
                onCategoryChange={ (category: string) => updateFilters({ category }) }
                onCategoryStep={ stepCategory }
                onOwnershipChange={ (ownership: OwnershipFilter) => updateFilters({ ownership }) }
                sort={ filters.sort }
                onSortChange={ (sort: CatalogSort) => updateFilters({ sort }) }
                generation={ filters.generation }
                onGenerationChange={ (generation: CatalogGeneration) => updateFilters({ generation }) }
                letter={ filters.letter }
                letters={ letters }
                onLetterChange={ (letter: CatalogLetter) => updateFilters({ letter }) }
                input={ filters.input }
                onInputChange={ (input: CatalogInputFilter) => updateFilters({ input }) }
                players={ filters.players }
                onPlayersChange={ (players: CatalogPlayerMode[]) => updateFilters({ players }) }
                features={ filters.features }
                onFeaturesChange={ (features: CatalogFeature[]) => updateFilters({ features }) }
                totalCount={ totalCount }
                hasActiveFilters={ filterActive }
                searchQuery={ trimmedSearch }
                onOpenLetterWheel={ () => {
                    setLetterWheelOpenedByHold(false)
                    setLetterWheelOpen(true)
                } }
                onClearFilters={ clearFilters }
                onClearAdvancedFilters={ clearAdvancedFilters }
            />

            { renderContent() }

            <LetterRadialMenu
                open={ letterWheelOpen }
                activeLetter={ filters.letter }
                letters={ letters }
                totalCount={ totalCount }
                openedByHold={ letterWheelOpenedByHold }
                onSelect={ handleWheelSelect }
                onClose={ () => {
                    setLetterWheelOpen(false)
                    setLetterWheelOpenedByHold(false)
                } }
            />

        </div>
    )
}

export default xCloudLibrary
