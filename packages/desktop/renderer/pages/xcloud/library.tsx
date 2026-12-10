import React from 'react'
import Head from 'next/head'
import Ipc from '../../lib/ipc'
import Link from 'next/link'
import Loader from '../../components/ui/loader'
import ViewportGrid from '../../components/ui/viewportgrid'
import GameTitleDynamic from '../../components/ui/game/titledynamic'
import BreadcrumbBar from '../../components/ui/breadcrumbbar'
import Button from '../../components/ui/button'
import CatalogFilterBar from '../../components/xcloud/catalogFilterBar'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { catalogGridKey, CategoryCount, cycleCategory, OwnershipFilter } from '../../../shared/catalogFilters'
import { useCatalogSessionState } from '../../lib/catalog-session'
import { GAMEPAD_FILTER_EVENT, GAMEPAD_FOCUS_REQUEST_EVENT } from '../../lib/use-gamepad-navigation'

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

    const trimmedSearch = filters.query.trim()
    const filterActive = trimmedSearch !== '' || filters.category !== ''

    const titlesQuery = useQuery(
        ['xCloudTitles', trimmedSearch, filters.category, filters.ownership],
        () => Ipc.send('xCloud', 'filterTitles', { name: trimmedSearch, category: filters.category, ownership: filters.ownership }),
        { staleTime: 60 * 1000, keepPreviousData: true, refetchInterval: filterActive ? 2000 : false }
    )

    const categoriesQuery = useQuery<CategoryCount[]>(
        ['xCloudCategories', filters.ownership],
        () => Ipc.send('xCloud', 'getCategories', { ownership: filters.ownership }),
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

    // LT / RT cycle the categories; focus then returns to the first visible title.
    React.useEffect(() => {
        const onFilter = (event: Event) => {
            const step = (event as CustomEvent<{ step?: number }>).detail?.step === -1 ? -1 : 1
            focusFirstTitleRef.current = true
            updateFilters({ category: cycleCategory(categoryNames, filters.category, step) })
        }
        window.addEventListener(GAMEPAD_FILTER_EVENT, onFilter)
        return () => window.removeEventListener(GAMEPAD_FILTER_EVENT, onFilter)
    }, [categoryNames, filters.category, updateFilters])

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

    // Y focuses the search box: open the OS on-screen keyboard where XenonStream can.
    React.useEffect(() => {
        const input = searchRef.current
        if (!input) {
            return
        }
        const onGamepadFocus = () => {
            void Promise.resolve(Ipc.send('app', 'showOnScreenKeyboard')).catch(() => undefined)
        }
        input.addEventListener('xenonstream:gamepad-search-focus', onGamepadFocus)
        return () => input.removeEventListener('xenonstream:gamepad-search-focus', onGamepadFocus)
    }, [])

    const clearFilters = React.useCallback(() => {
        setSearchTerm('')
        updateFilters({ query: '', category: '' })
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
            <ViewportGrid key={ catalogGridKey({ query: trimmedSearch, category: filters.category, ownership: filters.ownership }) } drawPagination={true}>
                { titles.map((item, index) => (
                    <GameTitleDynamic
                        titleId={ item }
                        key={ item }
                        initialFocus={ index === 0 }
                    />
                )) }
            </ViewportGrid>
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

            <CatalogFilterBar
                categories={ categories }
                category={ filters.category }
                ownership={ filters.ownership }
                onCategoryChange={ (category: string) => updateFilters({ category }) }
                onOwnershipChange={ (ownership: OwnershipFilter) => updateFilters({ ownership }) }
            />

            { renderContent() }

        </React.Fragment>
    )
}

export default xCloudLibrary
