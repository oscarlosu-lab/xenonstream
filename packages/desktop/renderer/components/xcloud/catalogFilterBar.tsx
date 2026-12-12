import React from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '../ui/buttonhints'
import {
    availableOwnershipFilters,
    CatalogSort,
    categoryLabel,
    CategoryCount,
    cycleCategory,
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
}

function CatalogFilterBar({
    categories,
    category,
    ownership,
    onCategoryChange,
    onCategoryStep,
    onOwnershipChange,
    sort,
    onSortChange,
}: CatalogFilterBarProps) {
    const step = onCategoryStep ?? onCategoryChange
    const { t } = useTranslation()
    const translate = React.useCallback((key: string, options?: { defaultValue?: string }) => String(t(key, options)), [t])

    const ownershipModes = availableOwnershipFilters()
    const ownershipLabels: Record<OwnershipFilter, string> = {
        all: t('catalog.ownership.all'),
        playable: t('catalog.ownership.playable'),
        gamepass: t('catalog.ownership.gamepass'),
        free: t('catalog.ownership.free'),
        owned: t('catalog.ownership.owned'),
    }

    const strip = React.useRef<HTMLDivElement>(null)
    const names = React.useMemo(() => categories.map((entry) => entry.name), [categories])

    // Keep the selected tab in view, like the console store pivots.
    React.useEffect(() => {
        const active = strip.current?.querySelector<HTMLElement>('[aria-checked="true"]')
        active?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    }, [category, categories])

    return (
        <div className="component_catalogfilters">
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

            <button
                type="button"
                aria-pressed={ sort === 'newest' }
                className={ sort === 'newest' ? 'btn btn-small btn-primary catalogfilters_chip' : 'btn btn-small catalogfilters_chip' }
                onClick={ () => onSortChange(sort === 'newest' ? 'default' : 'newest') }
            >
                { t('catalog.sortNewest') }
            </button>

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
    )
}

export default CatalogFilterBar
