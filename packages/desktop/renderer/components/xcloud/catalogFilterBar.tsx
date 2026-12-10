import React from 'react'
import { useTranslation } from 'react-i18next'
import {
    availableOwnershipFilters,
    categoryLabel,
    CategoryCount,
    OwnershipFilter,
} from '../../../shared/catalogFilters'

interface CatalogFilterBarProps {
    categories: CategoryCount[]
    category: string
    ownership: OwnershipFilter
    onCategoryChange: (category: string) => void
    onOwnershipChange: (ownership: OwnershipFilter) => void
}

const chipStyle: React.CSSProperties = {
    flex: '0 0 auto',
    margin: 0,
    whiteSpace: 'nowrap',
}

function CatalogFilterBar({
    categories,
    category,
    ownership,
    onCategoryChange,
    onOwnershipChange,
}: CatalogFilterBarProps) {
    const { t } = useTranslation()
    const translate = React.useCallback((key: string, options?: { defaultValue?: string }) => String(t(key, options)), [t])

    const ownershipModes = availableOwnershipFilters()
    const ownershipLabels: Record<OwnershipFilter, string> = {
        all: t('catalog.ownership.all'),
        playable: t('catalog.ownership.playable'),
        owned: t('catalog.ownership.owned'),
    }

    return (
        <div className="component_catalogfilters" style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '8px' }}>
            <div role="radiogroup" aria-label={t('catalog.ownership.label')} style={{ display: 'flex', gap: '4px', flex: '0 0 auto' }}>
                { ownershipModes.map((mode) => (
                    <button
                        key={ mode }
                        type="button"
                        role="radio"
                        aria-checked={ ownership === mode }
                        className={ ownership === mode ? 'btn btn-small btn-primary' : 'btn btn-small' }
                        style={ chipStyle }
                        onClick={ () => onOwnershipChange(mode) }
                    >
                        { ownershipLabels[mode] }
                    </button>
                )) }
            </div>

            <div
                role="radiogroup"
                aria-label={t('catalog.categoriesLabel')}
                style={{ display: 'flex', gap: '4px', overflowX: 'auto', overflowY: 'visible', paddingBottom: '4px', minWidth: 0 }}
            >
                <button
                    type="button"
                    role="radio"
                    aria-checked={ category === '' }
                    className={ category === '' ? 'btn btn-small btn-primary' : 'btn btn-small' }
                    style={ chipStyle }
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
                        className={ category === entry.name ? 'btn btn-small btn-primary' : 'btn btn-small' }
                        style={ chipStyle }
                        title={ `${categoryLabel(entry.name, translate)} (${entry.count})` }
                        onClick={ () => onCategoryChange(entry.name) }
                    >
                        { categoryLabel(entry.name, translate) }
                    </button>
                )) }
            </div>
        </div>
    )
}

export default CatalogFilterBar
