import React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '../ui/buttonhints'
import { scrollAppBodyToTop } from '../../lib/use-gamepad-navigation'
import {
    activeAdvancedFilterCount,
    availableOwnershipFilters,
    CATALOG_FEATURES,
    CATALOG_LETTERS,
    CATALOG_PLAYER_MODES,
    CATALOG_SORTS,
    CatalogFeature,
    CatalogGeneration,
    CatalogInputFilter,
    CatalogLetter,
    CatalogPlayerMode,
    CatalogSort,
    categoryLabel,
    CategoryCount,
    cycleCategory,
    LetterCount,
    OwnershipFilter,
} from '../../../shared/catalogFilters'

interface CatalogFilterBarProps {
    categories: CategoryCount[]
    category: string
    ownership: OwnershipFilter
    onCategoryChange: (category: string) => void
    /** LB / RB: switch tab and move focus back to the grid. Defaults to `onCategoryChange`. */
    onCategoryStep?: (category: string) => void
    onOwnershipChange: (ownership: OwnershipFilter) => void
    sort: CatalogSort
    onSortChange: (sort: CatalogSort) => void
    generation: CatalogGeneration
    onGenerationChange: (generation: CatalogGeneration) => void
    letter: CatalogLetter
    letters: LetterCount[]
    onLetterChange: (letter: CatalogLetter) => void
    input: CatalogInputFilter
    onInputChange: (input: CatalogInputFilter) => void
    players: CatalogPlayerMode[]
    onPlayersChange: (players: CatalogPlayerMode[]) => void
    features: CatalogFeature[]
    onFeaturesChange: (features: CatalogFeature[]) => void
    totalCount: number
    hasActiveFilters: boolean
    searchQuery?: string
    onOpenLetterWheel?: () => void
    onClearFilters: () => void
    onClearAdvancedFilters: () => void
}

const GENERATIONS: readonly CatalogGeneration[] = ['any', 'series', 'one']
const INPUTS: readonly CatalogInputFilter[] = ['any', 'controller', 'kbm']

function CatalogFilterBar({
    categories,
    category,
    ownership,
    onCategoryChange,
    onCategoryStep,
    onOwnershipChange,
    sort,
    onSortChange,
    generation,
    onGenerationChange,
    letter,
    letters,
    onLetterChange,
    input,
    onInputChange,
    players,
    onPlayersChange,
    features,
    onFeaturesChange,
    totalCount,
    hasActiveFilters,
    searchQuery,
    onOpenLetterWheel,
    onClearFilters,
    onClearAdvancedFilters,
}: CatalogFilterBarProps) {
    const step = onCategoryStep ?? onCategoryChange
    const { t } = useTranslation()
    const translate = React.useCallback((key: string, options?: { defaultValue?: string }) => String(t(key, options)), [t])
    const [filtersOpen, setFiltersOpen] = React.useState(false)

    const ownershipModes = availableOwnershipFilters()
    const ownershipLabels: Record<OwnershipFilter, string> = {
        all: t('catalog.ownership.all'),
        playable: t('catalog.ownership.playable'),
        gamepass: t('catalog.ownership.gamepass'),
        free: t('catalog.ownership.free'),
        owned: t('catalog.ownership.owned'),
    }

    const sortLabels: Record<CatalogSort, string> = {
        default: t('catalog.sortDefault'),
        recently_added: t('catalog.sortRecentlyAdded'),
        name: t('catalog.sortName'),
        name_desc: t('catalog.sortNameDesc'),
        newest: t('catalog.sortRelease'),
        recent: t('catalog.sortRecent'),
    }

    const generationLabels: Record<CatalogGeneration, string> = {
        any: t('catalog.console.any'),
        series: t('catalog.console.series'),
        one: t('catalog.console.one'),
    }

    const inputLabels: Record<CatalogInputFilter, string> = {
        any: t('catalog.input.any'),
        controller: t('catalog.input.controller'),
        kbm: t('catalog.input.kbm'),
    }

    const strip = React.useRef<HTMLDivElement>(null)
    const names = React.useMemo(() => categories.map((entry) => entry.name), [categories])
    const letterCountMap = React.useMemo(() => {
        const map = new Map<string, number>()
        for (const entry of letters) {
            map.set(entry.letter, entry.count)
        }
        return map
    }, [letters])
    const hasAnyLetters = React.useMemo(() => letters.some((entry) => entry.count > 0), [letters])
    const advancedCount = activeAdvancedFilterCount({ generation, input, players, features })

    // Keep the selected category tab in view, like the console store pivots.
    React.useEffect(() => {
        const active = strip.current?.querySelector<HTMLElement>('[aria-checked="true"]')
        active?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    }, [category, categories])

    const togglePlayerMode = (mode: CatalogPlayerMode) => {
        if (players.includes(mode)) {
            onPlayersChange(players.filter((item) => item !== mode))
        } else {
            onPlayersChange([...players, mode])
        }
    }

    const toggleFeature = (feat: CatalogFeature) => {
        if (features.includes(feat)) {
            onFeaturesChange(features.filter((item) => item !== feat))
        } else {
            onFeaturesChange([...features, feat])
        }
    }

    const countText = totalCount === 1
        ? t('catalog.gameCountOne')
        : t('catalog.gameCount', { count: totalCount })
    const activeCategoryLabel = category === ''
        ? t('catalog.allCategories')
        : categoryLabel(category, translate)
    const activeLetterLabel = letter === '' ? t('catalog.letters.all') : letter
    const trimmedSearchQuery = (searchQuery ?? '').trim()

    return (
        <React.Fragment>
        <div className="component_catalogfilters">
            { /* Bar 1: Filters drawer toggle + Access pills + Clear + Live game count */ }
            <div className="catalogfilters_primary">
                <button
                    type="button"
                    aria-expanded={ filtersOpen }
                    data-catalog-filters-toggle=""
                    className={ (filtersOpen || advancedCount > 0)
                        ? 'btn btn-small btn-primary catalogfilters_chip catalogfilters_filterbtn'
                        : 'btn btn-small catalogfilters_chip catalogfilters_filterbtn' }
                    onClick={ () => setFiltersOpen((open) => !open) }
                >
                    <i className="fa-solid fa-sliders" aria-hidden="true" />
                    <span>{ t('catalog.filters.button') }</span>
                    { advancedCount > 0 ? (
                        <span className="catalogfilters_badge">{ advancedCount }</span>
                    ) : null }
                </button>

                <div role="radiogroup" aria-label={t('catalog.ownership.label')} className="catalogfilters_group catalogfilters_ownership">
                    { ownershipModes.map((mode) => (
                        <button
                            key={ mode }
                            type="button"
                            role="radio"
                            aria-checked={ ownership === mode }
                            className={ ownership === mode ? 'btn btn-small btn-primary catalogfilters_chip' : 'btn btn-small catalogfilters_chip' }
                            onClick={ () => onOwnershipChange(mode) }
                        >
                            { ownershipLabels[mode] }
                        </button>
                    )) }
                </div>

                <div className="catalogfilters_meta">
                    { hasActiveFilters ? (
                        <button
                            type="button"
                            className="btn btn-small catalogfilters_chip catalogfilters_clearbtn"
                            onClick={ onClearFilters }
                        >
                            <i className="fa-solid fa-xmark" aria-hidden="true" />
                            <span>{ t('catalog.clearFilters') }</span>
                        </button>
                    ) : null }
                    <span className="catalogfilters_count" aria-live="polite">{ countText }</span>
                </div>
            </div>

            { /* Expandable Xbox-style Filter Panel: Console, Input, Players, Features */ }
            { filtersOpen ? (
                <div className="catalogfilters_panel" role="region" aria-label={ t('catalog.filters.button') }>
                    <div className="catalogfilters_panel_header">
                        <span className="catalogfilters_panel_title">
                            <i className="fa-solid fa-filter" aria-hidden="true" />
                            <span>{ t('catalog.filters.button') }</span>
                        </span>
                        <div className="catalogfilters_panel_actions">
                            { advancedCount > 0 ? (
                                <button
                                    type="button"
                                    className="btn btn-small catalogfilters_chip"
                                    onClick={ onClearAdvancedFilters }
                                >
                                    { t('catalog.filters.clear') }
                                </button>
                            ) : null }
                            <button
                                type="button"
                                className="btn btn-small catalogfilters_chip catalogfilters_panel_close"
                                aria-label={ t('catalog.filters.close') }
                                onClick={ () => setFiltersOpen(false) }
                            >
                                <i className="fa-solid fa-xmark" aria-hidden="true" />
                            </button>
                        </div>
                    </div>

                    <div className="catalogfilters_panel_row">
                        <span className="catalogfilters_rowlabel">{ t('catalog.console.label') }</span>
                        <div role="radiogroup" aria-label={ t('catalog.console.label') } className="catalogfilters_group catalogfilters_wrap">
                            { GENERATIONS.map((gen) => (
                                <button
                                    key={ gen }
                                    type="button"
                                    role="radio"
                                    aria-checked={ generation === gen }
                                    className={ generation === gen ? 'btn btn-small btn-primary catalogfilters_chip' : 'btn btn-small catalogfilters_chip' }
                                    onClick={ () => onGenerationChange(gen) }
                                >
                                    { generationLabels[gen] }
                                </button>
                            )) }
                        </div>
                    </div>

                    <div className="catalogfilters_panel_row">
                        <span className="catalogfilters_rowlabel">{ t('catalog.input.label') }</span>
                        <div role="radiogroup" aria-label={ t('catalog.input.label') } className="catalogfilters_group catalogfilters_wrap">
                            { INPUTS.map((mode) => (
                                <button
                                    key={ mode }
                                    type="button"
                                    role="radio"
                                    aria-checked={ input === mode }
                                    className={ input === mode ? 'btn btn-small btn-primary catalogfilters_chip' : 'btn btn-small catalogfilters_chip' }
                                    onClick={ () => onInputChange(mode) }
                                >
                                    { mode === 'controller' ? <i className="fa-solid fa-gamepad" aria-hidden="true" /> : null }
                                    { mode === 'kbm' ? <i className="fa-solid fa-keyboard" aria-hidden="true" /> : null }
                                    <span>{ inputLabels[mode] }</span>
                                </button>
                            )) }
                        </div>
                    </div>

                    <div className="catalogfilters_panel_row">
                        <span className="catalogfilters_rowlabel">{ t('catalog.players.label') }</span>
                        <div role="group" aria-label={ t('catalog.players.label') } className="catalogfilters_group catalogfilters_wrap">
                            { CATALOG_PLAYER_MODES.map((mode) => {
                                const active = players.includes(mode)
                                return (
                                    <button
                                        key={ mode }
                                        type="button"
                                        aria-pressed={ active }
                                        className={ active ? 'btn btn-small btn-primary catalogfilters_chip' : 'btn btn-small catalogfilters_chip' }
                                        onClick={ () => togglePlayerMode(mode) }
                                    >
                                        { t(`catalog.players.${mode}`) }
                                    </button>
                                )
                            }) }
                        </div>
                    </div>

                    <div className="catalogfilters_panel_row">
                        <span className="catalogfilters_rowlabel">{ t('catalog.features.label') }</span>
                        <div role="group" aria-label={ t('catalog.features.label') } className="catalogfilters_group catalogfilters_wrap">
                            { CATALOG_FEATURES.map((feat) => {
                                const active = features.includes(feat)
                                return (
                                    <button
                                        key={ feat }
                                        type="button"
                                        aria-pressed={ active }
                                        className={ active ? 'btn btn-small btn-primary catalogfilters_chip' : 'btn btn-small catalogfilters_chip' }
                                        onClick={ () => toggleFeature(feat) }
                                    >
                                        { t(`catalog.features.${feat}`) }
                                    </button>
                                )
                            }) }
                        </div>
                    </div>
                </div>
            ) : null }

            { /* Bar 2: Dedicated Sort & Novedades bar + quick active advanced filter pills */ }
            <div className="catalogfilters_sortbar">
                <span className="catalogfilters_barlabel">
                    <i className="fa-solid fa-arrow-down-wide-short" aria-hidden="true" />
                    <span>{ t('catalog.sortLabel') }</span>
                </span>
                <div role="radiogroup" aria-label={ t('catalog.sortLabel') } className="catalogfilters_group catalogfilters_sortgroup">
                    { CATALOG_SORTS.map((mode) => (
                        <button
                            key={ mode }
                            type="button"
                            role="radio"
                            aria-checked={ sort === mode }
                            data-catalog-sort={ mode }
                            className={ sort === mode ? 'btn btn-small btn-primary catalogfilters_chip' : 'btn btn-small catalogfilters_chip' }
                            onClick={ () => onSortChange(mode) }
                        >
                            { sortLabels[mode] }
                        </button>
                    )) }
                </div>

                { !filtersOpen && advancedCount > 0 ? (
                    <div className="catalogfilters_activepills">
                        { generation !== 'any' ? (
                            <button
                                type="button"
                                className="btn btn-small btn-primary catalogfilters_chip catalogfilters_activepill"
                                onClick={ () => onGenerationChange('any') }
                            >
                                <span>{ generationLabels[generation] }</span>
                                <i className="fa-solid fa-xmark" aria-hidden="true" />
                            </button>
                        ) : null }
                        { input !== 'any' ? (
                            <button
                                type="button"
                                className="btn btn-small btn-primary catalogfilters_chip catalogfilters_activepill"
                                onClick={ () => onInputChange('any') }
                            >
                                <span>{ inputLabels[input] }</span>
                                <i className="fa-solid fa-xmark" aria-hidden="true" />
                            </button>
                        ) : null }
                        { players.map((mode) => (
                            <button
                                key={ mode }
                                type="button"
                                className="btn btn-small btn-primary catalogfilters_chip catalogfilters_activepill"
                                onClick={ () => togglePlayerMode(mode) }
                            >
                                <span>{ t(`catalog.players.${mode}`) }</span>
                                <i className="fa-solid fa-xmark" aria-hidden="true" />
                            </button>
                        )) }
                        { features.map((feat) => (
                            <button
                                key={ feat }
                                type="button"
                                className="btn btn-small btn-primary catalogfilters_chip catalogfilters_activepill"
                                onClick={ () => toggleFeature(feat) }
                            >
                                <span>{ t(`catalog.features.${feat}`) }</span>
                                <i className="fa-solid fa-xmark" aria-hidden="true" />
                            </button>
                        )) }
                    </div>
                ) : null }
            </div>

            { /* Bar 3: Dedicated Xbox Series A-Z letter bar */ }
            <div className="catalogfilters_letterbar">
                <div role="radiogroup" aria-label={ t('catalog.letters.label') } data-gamepad-strip="" className="catalogfilters_letterstrip">
                    <button
                        type="button"
                        role="radio"
                        aria-checked={ letter === '' }
                        data-catalog-letter="all"
                        className={ letter === '' ? 'btn btn-small btn-primary catalogfilters_chip catalogfilters_letterbtn catalogfilters_letterall' : 'btn btn-small catalogfilters_chip catalogfilters_letterbtn catalogfilters_letterall' }
                        onClick={ () => onLetterChange('') }
                    >
                        { t('catalog.letters.all') }
                    </button>
                    { CATALOG_LETTERS.map((bucket) => {
                        const count = letterCountMap.get(bucket) ?? 0
                        const disabled = hasAnyLetters && count === 0
                        const active = letter === bucket
                        return (
                            <button
                                key={ bucket }
                                type="button"
                                role="radio"
                                aria-checked={ active }
                                disabled={ disabled }
                                data-catalog-letter={ bucket }
                                title={ `${bucket} (${count})` }
                                aria-label={ `${t('catalog.letters.filterBy', { letter: bucket })} (${count})` }
                                className={ active
                                    ? 'btn btn-small btn-primary catalogfilters_chip catalogfilters_letterbtn'
                                    : 'btn btn-small catalogfilters_chip catalogfilters_letterbtn' }
                                onClick={ () => onLetterChange(active ? '' : bucket) }
                            >
                                { bucket }
                            </button>
                        )
                    }) }
                </div>
            </div>
        </div>

        { /* Bar 4: Sticky top context + category strip with LB / RB console pivots & active filters indicator */ }
        <div className="catalogfilters_stickybar">
            <div className="catalogfilters_stickycontext">
                <button
                    type="button"
                    data-gamepad-skip=""
                    tabIndex={ -1 }
                    className={ ownership !== 'playable'
                        ? 'btn btn-small catalogfilters_stickypill catalogfilters_stickypill_active'
                        : 'btn btn-small catalogfilters_stickypill' }
                    onClick={ () => scrollAppBodyToTop() }
                >
                    <span>{ ownershipLabels[ownership] }</span>
                </button>
                <button
                    type="button"
                    data-gamepad-skip=""
                    tabIndex={ -1 }
                    className={ sort !== 'default'
                        ? 'btn btn-small catalogfilters_stickypill catalogfilters_stickypill_active'
                        : 'btn btn-small catalogfilters_stickypill' }
                    onClick={ () => scrollAppBodyToTop() }
                >
                    <span>{ sortLabels[sort] }</span>
                </button>
                <button
                    type="button"
                    data-catalog-sticky-letter=""
                    data-gamepad-skip=""
                    tabIndex={ -1 }
                    className={ letter !== ''
                        ? 'btn btn-small catalogfilters_stickypill catalogfilters_stickypill_active'
                        : 'btn btn-small catalogfilters_stickypill' }
                    onClick={ () => onOpenLetterWheel?.() }
                >
                    <Glyph button="rt" />
                    <span>{ t('catalog.sticky.letter', { value: activeLetterLabel }) }</span>
                </button>
                { advancedCount > 0 ? (
                    <button
                        type="button"
                        data-gamepad-skip=""
                        tabIndex={ -1 }
                        className="btn btn-small catalogfilters_stickypill catalogfilters_stickypill_active"
                        onClick={ () => {
                            setFiltersOpen(true)
                            scrollAppBodyToTop()
                        } }
                    >
                        <i className="fa-solid fa-sliders" aria-hidden="true" />
                        <span>{ t('catalog.filters.button') }</span>
                        <span className="catalogfilters_badge">{ advancedCount }</span>
                    </button>
                ) : null }
                { trimmedSearchQuery !== '' ? (
                    <button
                        type="button"
                        data-gamepad-skip=""
                        tabIndex={ -1 }
                        className="btn btn-small catalogfilters_stickypill catalogfilters_stickypill_active"
                        title={ trimmedSearchQuery }
                        onClick={ () => scrollAppBodyToTop() }
                    >
                        <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
                        <span className="catalogfilters_stickysearch">&ldquo;{ trimmedSearchQuery }&rdquo;</span>
                    </button>
                ) : null }
                <span className="catalogfilters_stickycount" title={ activeCategoryLabel }>
                    <strong className="catalogfilters_stickycat">{ activeCategoryLabel }</strong>
                    <span>·</span>
                    <span>{ countText }</span>
                </span>
            </div>
            <div className="catalogfilters_tabs">
                { /* LB / RB switch tabs from anywhere on the page; the pad skips these buttons when moving focus. */ }
                <button
                    type="button"
                    className="catalogfilters_tabstep"
                    aria-label={ t('catalog.previousCategory') }
                    data-gamepad-page-prev=""
                    data-gamepad-skip=""
                    tabIndex={ -1 }
                    onClick={ () => step(cycleCategory(names, category, -1)) }
                ><Glyph button="lb" /></button>
                <div
                    ref={ strip }
                    role="radiogroup"
                    aria-label={t('catalog.categoriesLabel')}
                    data-gamepad-strip=""
                    className="catalogfilters_group catalogfilters_categories"
                >
                    <button
                        type="button"
                        role="radio"
                        aria-checked={ category === '' }
                        className={ category === '' ? 'btn btn-small btn-primary catalogfilters_chip' : 'btn btn-small catalogfilters_chip' }
                        onClick={ () => onCategoryChange('') }
                    >
                        { t('catalog.allCategories') }
                    </button>
                    { categories.map((entry) => (
                        <button
                            key={ entry.name }
                            type="button"
                            role="radio"
                            aria-checked={ category === entry.name }
                            className={ category === entry.name ? 'btn btn-small btn-primary catalogfilters_chip' : 'btn btn-small catalogfilters_chip' }
                            title={ `${categoryLabel(entry.name, translate)} (${entry.count})` }
                            onClick={ () => onCategoryChange(entry.name) }
                        >
                            { categoryLabel(entry.name, translate) }
                        </button>
                    )) }
                </div>
                <button
                    type="button"
                    className="catalogfilters_tabstep"
                    aria-label={ t('catalog.nextCategory') }
                    data-gamepad-page-next=""
                    data-gamepad-skip=""
                    tabIndex={ -1 }
                    onClick={ () => step(cycleCategory(names, category, 1)) }
                ><Glyph button="rb" /></button>
            </div>
        </div>
        </React.Fragment>
    )
}

export default CatalogFilterBar
