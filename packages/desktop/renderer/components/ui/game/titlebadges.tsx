import React from 'react'
import { useTranslation } from 'react-i18next'
import { computeTitleBadges, TitleBadge, TitleBadgeSource } from '../../../../shared/titleBadges'

interface Props {
    source?: TitleBadgeSource | null;
    /** Tiles show only the ownership badge plus Series X|S to stay readable at 140 px. */
    compact?: boolean;
}

const COMPACT_BADGES: readonly TitleBadge[] = ['owned', 'gamepass', 'free', 'series']

function TitleBadges({ source, compact = false }: Props) {
    const { t } = useTranslation()
    let badges = computeTitleBadges(source)
    if (compact) {
        badges = badges.filter((badge) => COMPACT_BADGES.indexOf(badge) !== -1).slice(0, 2)
    }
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
