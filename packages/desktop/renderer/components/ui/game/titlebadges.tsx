import React from 'react'
import { useTranslation } from 'react-i18next'
import { compactTitleBadges, computeTitleBadges, TitleBadgeSource } from '../../../../shared/titleBadges'

interface Props {
    source?: TitleBadgeSource | null;
    /** Tiles show only the ownership badge plus the console version to stay readable at 140 px. */
    compact?: boolean;
}

function TitleBadges({ source, compact = false }: Props) {
    const { t } = useTranslation()
    const badges = compact ? compactTitleBadges(source) : computeTitleBadges(source)
    if (badges.length === 0) return null

    return (
        <div className={ `component_titlebadges${compact ? ' component_titlebadges_compact' : ''}` } aria-hidden={ compact ? 'true' : undefined }>
            { badges.map((badge) => (
                <span key={ badge } className={ `component_titlebadge component_titlebadge_${badge}` } title={ t(`badges.${badge}Long`) }>
                    { t(`badges.${badge}`) }
                </span>
            )) }
        </div>
    )
}

export default TitleBadges
