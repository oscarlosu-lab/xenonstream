import React from 'react'
import Head from 'next/head'
import Ipc from '../../lib/ipc'
import Link from 'next/link'
import Loader from '../../components/ui/loader'
import ScrollGrid from '../../components/ui/scrollgrid'
import GameTitleDynamic from '../../components/ui/game/titledynamic'
import BreadcrumbBar from '../../components/ui/breadcrumbbar'
import Button from '../../components/ui/button'
import CatalogFilterBar from '../../components/xcloud/catalogFilterBar'
import LibraryButtonsTip from '../../components/xcloud/libraryButtonsTip'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { CatalogGeneration, CatalogSort, catalogGridKey, CategoryCount, OwnershipFilter } from '../../../shared/catalogFilters'
import { SEARCH_FILLED_EVENT } from '../../../shared/buttonHints'
import { useCatalogSessionState } from '../../lib/catalog-session'
import { requestOnScreenKeyboard } from '../../components/ui/osk/host'
import { GAMEPAD_FOCUS_REQUEST_EVENT } from '../../lib/use-gamepad-navigation'

const SEARCH_DEBOUNCE_MS = 150

function xCloudLibrary() {
    const { t } = useTranslation()
    const [filters, updateFilters] = useCatalogSessionState()
    const [searchTerm, setSearchTerm] = React.useState(filters.query)
    const searchRef = React.useRef<HTMLInputElement>(null)
    const focusFirstTitleRef = React.useRef(false)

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
    const filterActive = trimmedSearch !== '' || filters.category !== '' || filters.generation !== 'any'

    const titlesQuery = useQuery(
        ['xCloudTitles', trimmedSearch, filters.category, filters.ownership, filters.generation, filters.sort],
        () => Ipc.send('xCloud', 'filterTitles', { name: trimmedSearch, category: filters.category, ownership: filters.ownership, generation: filters.generation, sort: filters.sort }),
        // Names, categories and dates arrive in the background after the title list
        { staleTime: 60 * 1000, keepPreviousData: true, refetchInterval: (filterActive || filters.sort !== 'default') ? 2000 : false }
    )

    const categoriesQuery = useQuery<CategoryCount[]>(
        ['xCloudCategories', filters.ownership, filters.generation],
        () => Ipc.send('xCloud', 'getCategories', { ownership: filters.ownership, generation: filters.generation }),
        { staleTime: 60 * 1000, keepPreviousData: true, refetchInterval: (data) => (data && data.length > 0) ? 30 * 1000 : 3000 }
    )

    const titles: string[] = titlesQuery.data || []
    const categories: CategoryCount[] = React.useMemo(() => categoriesQuery.data || [], [categoriesQuery.data])
    const categoryNames = React.useMemo(() => categories.map((entry) => entry.name), [categories])

    // A category that no longer has titles (e.g. after switching the ownership toggle) falls back to "All".
    React.useEffect(() => {
        if (filters.category !== '' && categoryNames.length > 0 && !categoryNames.includes(filters.category)) {
            updateFilters({ category: '' })
        }
    }, [categoryNames, filters.category, updateFilters])

    // LB / RB switch the category tab (buttons in the filter bar); focus then returns to the first title.
    // LT / RT jump one screen inside the grid (ScrollGrid).
    const stepCategory = React.useCallback((category: string) => {
        focusFirstTitleRef.current = true
        updateFilters({ category })
        window.scrollTo({ top: 0 })
    }, [updateFilters])

    React.useEffect(() => {
        if (!focusFirstTitleRef.current || titlesQuery.isFetching) {
            return
        }
        let frames = 0
        let raf = 0
        const tryFocus = () => {
            const first = document.querySelector<HTMLElement>('#app_body_container [data-gamepad-tile]')
            if (first) {
                focusFirstTitleRef.current = false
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
    }, [titles, titlesQuery.isFetching])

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
        updateFilters({ query: '', category: '', generation: 'any' })
    }, [updateFilters])

    const renderContent = () => {
        if (titlesQuery.isLoading && !titlesQuery.data) {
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
            <ScrollGrid key={ catalogGridKey({ query: trimmedSearch, category: filters.category, ownership: filters.ownership, generation: filters.generation, sort: filters.sort }) } gamepadJump={ true }>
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
        <React.Fragment>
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
            />

            { renderContent() }

        </React.Fragment>
    )
}

export default xCloudLibrary
