import React from 'react'
import ViewportGrid from '../ui/viewportgrid'
import GameTitleDynamic from '../ui/game/titledynamic'
import Loader from '../ui/loader'
import { useTranslation } from 'react-i18next'

interface Props {
  children: React.ReactNode;
  titles: string[];
  loading?: boolean;
  initialFocusFirst?: boolean;
  emptyText?: string;
}

function TitleRow({
    children,
    titles,
    loading = false,
    initialFocusFirst = false,
    emptyText,
}: Props) {
    const { t } = useTranslation()
    const list = Array.isArray(titles) ? titles : []

    return (
        <React.Fragment>
            <div>
                <h2 className="title">{ children }</h2>

                { (list.length === 0) ? (
                    loading ? (
                        <ViewportGrid maxHeight={ 140 }>
                            <Loader></Loader>
                        </ViewportGrid>
                    ) : (
                        <p style={{ padding: '12px 16px', color: '#94a3b8', fontSize: '14px' }}>
                            {emptyText ?? t('page.xCloud.noRecentGames', 'No recent games yet.')}
                        </p>
                    )
                ) : (
                    // Console-style row: one line of tiles that scrolls sideways as focus moves, instead of cutting tiles off.
                    <div className="component_titlerow_scroller" role="list" data-gamepad-row="">
                        { list.map((item, index) => (
                            <div className="component_titlerow_item" role="listitem" key={ item }>
                                <GameTitleDynamic
                                    titleId={ item }
                                    initialFocus={ initialFocusFirst && index === 0 }
                                />
                            </div>
                        )) }
                    </div>
                ) }
            </div>
        </React.Fragment>
    )
}

export default TitleRow
